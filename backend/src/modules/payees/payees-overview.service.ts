import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { refundSql } from '../../common/utils/counted-transactions.util';
import { roundToScale } from '../../common/utils/money.util';
import { rankKnown } from '../../common/utils/rank.util';
import { readablePrivateSql } from '../../common/utils/transaction-privacy.util';
import { clockToday } from '../../common/utils/workspace-clock.util';
import type {
  PayeeDuplicateGroups,
  PayeeSummary,
  PayeesOverview,
  PayeesOverviewQuery,
} from '../../contracts';
import { rated } from '../../contracts/money/rated';
import { Category } from '../../entities/category.entity';
import { Payee } from '../../entities/payee.entity';
import { Transaction, TransactionType } from '../../entities/transaction.entity';
import { ClassificationService } from '../classification/services/classification.service';
import {
  addAmount,
  type CurrencyAmounts,
  normalizeCurrencyCode,
} from '../exchange-rates/currency-converter';
import {
  convertRows,
  type DayRow,
  loadDayConverter,
  wasLeftOut,
} from '../exchange-rates/day-converter';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { WorkspaceCurrencyService } from '../workspaces/workspace-currency.service';
import { payeeDomains } from './payee-domains';
import { likelyDuplicateGroups } from './payee-duplicate-groups';
import {
  categoryNamesOf,
  lastDayOf,
  monthsTo,
  NET_AMOUNT_SQL,
  onSide,
  payeeFlows,
  SIDE_SQL,
  TX_DAY,
  toDateOnly,
} from './payee-flows';
import { UNDECIDED_CATEGORY_SOURCES } from './payee-undecided';

const DEFAULT_LIMIT = 50;

/**
 * What went to each payee and came from it: the Payees page and the payee
 * card. Counted like every income and spending figure (`onlyFlows`, no
 * transfers between own accounts), and without another member's private rows,
 * the same rule the payee list follows: a total would tie the merchant to them.
 */
@Injectable()
export class PayeesOverviewService {
  constructor(
    @InjectRepository(Payee)
    private readonly payeeRepository: Repository<Payee>,
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly classificationService: ClassificationService,
    private readonly exchangeRates: ExchangeRatesService,
    private readonly workspaceCurrency: WorkspaceCurrencyService,
  ) {}

  async overview(
    workspaceId: string,
    query: PayeesOverviewQuery,
    viewerMemberId: string | null,
  ): Promise<PayeesOverview> {
    const direction =
      query.direction === 'income' ? TransactionType.INCOME : TransactionType.EXPENSE;
    const page = query.page ?? 1;
    const limit = query.limit ?? DEFAULT_LIMIT;
    const search = query.search?.trim() ?? '';
    const end = query.month
      ? lastDayOf(query.month)
      : await clockToday(this.transactionRepository, workspaceId);
    const target = normalizeCurrencyCode(await this.workspaceCurrency.resolve(workspaceId));

    const grouped = payeeFlows(this.transactionRepository, workspaceId, viewerMemberId)
      .innerJoin(Payee, 'payee', 'payee.id = transaction.payeeId')
      .select('transaction.payeeId', 'payeeId')
      .addSelect('transaction.currency', 'currency')
      .addSelect(TX_DAY, 'day')
      .addSelect('COUNT(*)', 'count') // One bucket per distinct amount: each row converts and rounds on its own.
      .addSelect(NET_AMOUNT_SQL, 'amount')
      .addSelect(`COUNT(*) FILTER (WHERE NOT ${refundSql('transaction')})`, 'purchases')
      .addSelect('MAX(transaction.transactionDate)', 'lastSeen')
      .andWhere(onSide(direction));
    if (query.month) {
      grouped
        .andWhere('transaction.transactionDate >= :from', { from: `${query.month}-01` })
        .andWhere('transaction.transactionDate <= :end', { end });
    }
    if (search) {
      grouped.andWhere("payee.name ILIKE :pattern ESCAPE '\\'", {
        pattern: `%${search.replace(/[\\%_]/g, char => `\\${char}`)}%`,
      });
    }

    const monthQuery = payeeFlows(this.transactionRepository, workspaceId, viewerMemberId)
      .select(`to_char(transaction.transactionDate, 'YYYY-MM')`, 'month')
      .addSelect('COUNT(*)', 'count')
      .andWhere(onSide(direction))
      .andWhere('transaction.transactionDate >= :first', {
        first: `${monthsTo(new Date(end)).at(-1)}-01`,
      })
      .andWhere('transaction.transactionDate <= :end', { end });

    const [rows, monthRows] = await Promise.all([
      grouped
        .groupBy('transaction.payeeId')
        .addGroupBy('transaction.currency')
        .addGroupBy(TX_DAY)
        .addGroupBy(NET_AMOUNT_SQL)
        .getRawMany<
          DayRow<'payeeId' | 'count' | 'purchases' | 'amount'> & { lastSeen: string | Date }
        >(),
      monthQuery.groupBy('1').getRawMany<{ month: string; count: string }>(),
    ]);

    // Each day at its own rate, as Reports and the dashboard count a payee.
    const convert = await loadDayConverter(this.exchangeRates, target, rows, workspaceId);

    const byPayee = new Map<
      string,
      { count: number; amount: number; lastSeen: string | null; unrated: boolean }
    >();
    for (const row of rows) {
      const entry = byPayee.get(row.payeeId) ?? {
        count: 0,
        amount: 0,
        lastSeen: null,
        unrated: false,
      };
      entry.count += Number(row.purchases);
      const converted = convertRows(convert, row, target);
      entry.amount += converted;
      // A row that came out as 0 for want of a rate makes the payee's figure a dash.
      if (wasLeftOut(convert, row, converted)) entry.unrated = true;
      const seen = toDateOnly(row.lastSeen);
      if (seen && (!entry.lastSeen || seen > entry.lastSeen)) {
        entry.lastSeen = seen;
      }
      byPayee.set(row.payeeId, entry);
    }

    const ranked = rankKnown(
      byPayee,
      ([, total]) => (total.unrated ? null : total.amount),
      ([, a], [, b]) => b.count - a.count,
    );
    const pageIds = ranked.slice((page - 1) * limit, page * limit).map(([id]) => id);
    const [payees, defaults] = await Promise.all([
      pageIds.length
        ? this.payeeRepository.find({ where: { id: In(pageIds), workspaceId } })
        : Promise.resolve([] as Payee[]),
      this.classificationService.categoriesForPayees(workspaceId, pageIds),
    ]);
    const categoryNames = await categoryNamesOf(
      this.categoryRepository,
      workspaceId,
      [...defaults.values()].map(match => match.categoryId),
    );
    const payeeById = new Map(payees.map(payee => [payee.id, payee]));
    const domains = await payeeDomains(this.payeeRepository.manager, workspaceId, payees);
    const counts = new Map(monthRows.map(row => [row.month, Number(row.count)]));

    return {
      currency: target,
      rows: pageIds.flatMap(id => {
        const payee = payeeById.get(id);
        const totals = byPayee.get(id);
        if (!(payee && totals)) {
          return [];
        }
        const categoryId = defaults.get(id)?.categoryId;
        return [
          {
            id,
            name: payee.name,
            mode: payee.mode,
            category:
              categoryId && categoryNames.has(categoryId)
                ? { id: categoryId, name: categoryNames.get(categoryId) as string }
                : null,
            vendorDomain: domains.get(id) ?? null,
            count: totals.count,
            amount: totals.unrated ? null : roundToScale(totals.amount),
            lastSeen: totals.lastSeen,
          },
        ];
      }),
      totalPayees: byPayee.size,
      totalAmount: rated(convert.missingFrom).known(
        roundToScale(ranked.reduce((sum, [, totals]) => sum + totals.amount, 0)),
      ),
      months: monthsTo(new Date(end)).map(month => ({ month, count: counts.get(month) ?? 0 })),
      missingRates: convert.missing,
    };
  }

  async summary(
    workspaceId: string,
    payeeId: string,
    viewerMemberId: string | null,
  ): Promise<PayeeSummary> {
    const payee = await this.payeeRepository.findOne({ where: { id: payeeId, workspaceId } });
    if (!payee) {
      throw new NotFoundException(appError('PAYEE_NOT_FOUND'));
    }
    const today = await clockToday(this.transactionRepository, workspaceId);
    const months = monthsTo(new Date(today)).reverse();
    const target = normalizeCurrencyCode(await this.workspaceCurrency.resolve(workspaceId));

    const [byMonth, span, aliases, subscriptions, undecided, domains] = await Promise.all([
      payeeFlows(this.transactionRepository, workspaceId, viewerMemberId)
        .select(`to_char(transaction.transactionDate, 'YYYY-MM')`, 'month')
        .addSelect(SIDE_SQL, 'type')
        .addSelect('transaction.currency', 'currency')
        .addSelect(TX_DAY, 'day')
        .addSelect('COUNT(*)', 'count')
        .addSelect(NET_AMOUNT_SQL, 'amount')
        .addSelect(`COUNT(*) FILTER (WHERE NOT ${refundSql('transaction')})`, 'purchases')
        .andWhere('transaction.payeeId = :payeeId', { payeeId })
        .andWhere('transaction.transactionDate >= :first', { first: `${months[0]}-01` })
        .groupBy('1')
        .addGroupBy('2')
        .addGroupBy('3')
        .addGroupBy('4')
        .addGroupBy('6')
        .getRawMany<
          DayRow<'month' | 'count' | 'purchases' | 'amount'> & { type: TransactionType }
        >(),
      payeeFlows(this.transactionRepository, workspaceId, viewerMemberId)
        .select('COUNT(*)', 'count')
        .addSelect('MIN(transaction.transactionDate)', 'firstSeen')
        .addSelect('MAX(transaction.transactionDate)', 'lastSeen')
        .andWhere('transaction.payeeId = :payeeId', { payeeId })
        .getRawOne<{ count: string; firstSeen: string | null; lastSeen: string | null }>(),
      // The latest name each alias was seen under, from a row the viewer may read.
      this.transactionRepository.query(
        `SELECT alias.payee_key AS key,
           (SELECT t.counterparty_name FROM transactions t
             WHERE t.workspace_id = alias.workspace_id AND t.payee_key = alias.payee_key
               AND ${readablePrivateSql('t', '$3')}
             ORDER BY t.transaction_date DESC LIMIT 1) AS example
         FROM payee_aliases alias
         WHERE alias.workspace_id = $1 AND alias.payee_id = $2
         ORDER BY alias.payee_key`,
        [workspaceId, payeeId, viewerMemberId],
      ) as Promise<Array<{ key: string; example: string | null }>>,
      this.transactionRepository.query(
        `SELECT s.id, s.vendor_name AS name FROM subscription_payees link
           JOIN subscriptions s ON s.id = link.subscription_id AND s.workspace_id = link.workspace_id
         WHERE link.workspace_id = $1 AND link.payee_id = $2
         ORDER BY s.vendor_name`,
        [workspaceId, payeeId],
      ) as Promise<Array<{ id: string; name: string }>>,
      this.transactionRepository
        .createQueryBuilder('transaction')
        .where('transaction.workspaceId = :workspaceId', { workspaceId })
        .andWhere('transaction.payeeId = :payeeId', { payeeId })
        .andWhere('transaction.isDuplicate = false')
        .andWhere('transaction.taxLocked = false')
        .andWhere(
          '(transaction.categoryId IS NULL OR transaction.categorySource IN (:...undecided))',
          { undecided: UNDECIDED_CATEGORY_SOURCES },
        )
        .getCount(),
      payeeDomains(this.payeeRepository.manager, workspaceId, [payee]),
    ]);

    const convert = await loadDayConverter(this.exchangeRates, target, byMonth, workspaceId);
    const spent: CurrencyAmounts = new Map();
    const received: CurrencyAmounts = new Map();
    const unratedMonths = new Set<string>();
    let spentCount = 0;
    for (const row of byMonth) {
      const value = convertRows(convert, row, target);
      if (wasLeftOut(convert, row, value)) unratedMonths.add(row.month);
      if (row.type === TransactionType.EXPENSE) {
        addAmount(spent, row.month, value);
        spentCount += Number(row.purchases);
      } else {
        addAmount(received, row.month, value);
      }
    }
    const { known } = rated(convert.missingFrom);
    const spentLastYear = [...spent.values()].reduce((sum, value) => sum + value, 0);

    return {
      currency: target,
      months: months.map(month => ({
        month,
        spent: unratedMonths.has(month) ? null : roundToScale(spent.get(month) ?? 0),
        received: unratedMonths.has(month) ? null : roundToScale(received.get(month) ?? 0),
      })),
      spentLastYear: known(roundToScale(spentLastYear)),
      receivedLastYear: known(
        roundToScale([...received.values()].reduce((sum, value) => sum + value, 0)),
      ),
      count: Number(span?.count ?? 0),
      spentCount,
      averageSpent: spentCount > 0 ? known(roundToScale(spentLastYear / spentCount)) : null,
      firstSeen: toDateOnly(span?.firstSeen ?? null),
      lastSeen: toDateOnly(span?.lastSeen ?? null),
      aliases,
      subscriptions,
      vendorDomain: domains.get(payee.id) ?? null,
      undecidedCount: undecided,
      missingRates: convert.missing,
    };
  }

  /** Groups of payees that look like one business, each with how many rows it holds. */
  async duplicates(
    workspaceId: string,
    viewerMemberId: string | null,
  ): Promise<PayeeDuplicateGroups> {
    return likelyDuplicateGroups(this.payeeRepository, workspaceId, viewerMemberId);
  }
}
