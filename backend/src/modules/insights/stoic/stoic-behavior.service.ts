import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import {
  flowsSql,
  netFlowAmountSql,
  refundSql,
  spendingSideSql,
} from '../../../common/utils/counted-transactions.util';
import { roundToScale } from '../../../common/utils/money.util';
import {
  PRIVACY_VIEWER_PARAM,
  readablePrivateSql,
} from '../../../common/utils/transaction-privacy.util';
import { Subscription, SubscriptionStatus } from '../../../entities/subscription.entity';
import { Transaction, TransactionType } from '../../../entities/transaction.entity';
import { RESERVE_WALLET_TYPES } from '../../../entities/wallet.entity';
import { computeMonthRange, toMonthKey } from '../../budgets/budget-period.util';
import { spendableBalance } from '../../dashboard/opening-balance';
import {
  convertRows,
  DAY_SQL,
  type DayRow,
  loadDayConverter,
} from '../../exchange-rates/day-converter';
import { ExchangeRatesService } from '../../exchange-rates/exchange-rates.service';
import { buildRateMap } from '../../goals/goal-money.util';
import { unconfirmedRowsQuery } from '../../review-inbox/review-queue.queries';
import { convertStrict, nullWhenUnrated } from '../analyzers/unrated-rows';
import { monthlyTotalOf } from './subscription-monthly';

export interface MerchantMonth {
  /** The payee's name when the row has one, so one shop under two bank spellings is one. */
  name: string;
  /** The bank's own text carrying most of the money: what the reports list by. */
  bankName: string;
  /** The category most of this merchant's spending was filed under. */
  categoryId: string | null;
  count: number;
  total: number;
}

export interface CashFlowMonth {
  /** `YYYY-MM`. */
  month: string;
  income: number;
  expense: number;
}

/**
 * How the money was spent rather than on what: which merchants, how often,
 * on which days, against which income. The dashboard shows the same raw
 * material; the Stoic analyzer reads it for habits.
 */
export interface StoicBehavior {
  /** Expense per merchant in the judged month. */
  merchants: MerchantMonth[];
  /** Purchase count per merchant in the month before it. */
  previousCounts: Record<string, number>;
  /** Weekend (Sat–Sun) and total expense per category in the judged month. */
  weekendByCategory: Record<string, number>;
  totalByCategory: Record<string, number>;
  /** The judged month and the seven before it, newest first. */
  cashFlow: CashFlowMonth[];
  /** `monthlyTotal` is null while a subscription is in a currency with no rate. */
  subscriptions: { count: number; monthlyTotal: number | null };
  /** Rows of the judged month still waiting in Review, which no figure counts yet. */
  unconfirmedRows: number;
  /** Currencies with no rate on a day the figures above needed: they are left out, so no habit is judged from them. */
  missing: Array<{ currency: string; firstDay: string }>;
}

/** The judged month and seven before it: enough for two finished quarters side by side. */
const CASH_FLOW_MONTHS = 8;

const MERCHANT_NAME_SQL = 'COALESCE(payee.name, t.counterparty_name)';

/** The row's side: a refund (income into an expense category) is spending. */
const SIDE_SQL = `(CASE WHEN ${refundSql('t')} THEN 'expense' ELSE t.transaction_type::text END)`;

type MerchantRow = DayRow<'name' | 'bankName' | 'total' | 'count'> & { categoryId: string | null };
type WeekdayRow = DayRow<'total' | 'count'> & { categoryId: string | null; weekend: boolean };
type FlowRow = DayRow<'month' | 'total' | 'count'> & { type: TransactionType };
/** A bucket of rows sharing an amount, in the workspace currency: each row converted and rounded, then added. */
type BucketConvert = (row: DayRow<'total' | 'count'>) => number;

@Injectable()
export class StoicBehaviorService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Subscription)
    private readonly subscriptionRepository: Repository<Subscription>,
    private readonly exchangeRatesService: ExchangeRatesService,
  ) {}

  /** Everything for the month that starts at `monthStart`, converted to `currency`. */
  async load(workspaceId: string, currency: string, monthStart: Date): Promise<StoicBehavior> {
    const month = computeMonthRange(monthStart);
    const previous = computeMonthRange(
      new Date(monthStart.getFullYear(), monthStart.getMonth() - 1, 1),
    );
    const flowStart = new Date(
      monthStart.getFullYear(),
      monthStart.getMonth() - (CASH_FLOW_MONTHS - 1),
      1,
    );

    // Advice is the workspace's and names merchants, so nobody's private rows
    // feed the merchant lists; their money still counts in every total below.
    const named = readablePrivateSql('t');
    const nobody = { [PRIVACY_VIEWER_PARAM]: null };
    const [
      merchantRows,
      currentCounts,
      previousRows,
      weekdayRows,
      flowRows,
      subscriptions,
      unconfirmedRows,
    ] = await Promise.all([
      this.expenses(workspaceId, month)
        .andWhere(named, nobody)
        .leftJoin('t.payee', 'payee')
        .select(MERCHANT_NAME_SQL, 'name')
        .addSelect('t.counterparty_name', 'bankName')
        .addSelect('t.category_id', 'categoryId')
        .addSelect('t.currency', 'currency')
        .addSelect(DAY_SQL, 'day')
        .addSelect(netFlowAmountSql('t'), 'total')
        .addSelect('COUNT(*)', 'count')
        .groupBy(MERCHANT_NAME_SQL)
        .addGroupBy('t.counterparty_name')
        .addGroupBy('t.category_id')
        .addGroupBy('t.currency')
        .addGroupBy(DAY_SQL)
        .addGroupBy(netFlowAmountSql('t'))
        .getRawMany<MerchantRow>(),
      this.purchaseCounts(workspaceId, month),
      this.purchaseCounts(workspaceId, previous),
      this.expenses(workspaceId, month)
        .select('t.category_id', 'categoryId')
        .addSelect('t.currency', 'currency')
        .addSelect(DAY_SQL, 'day')
        .addSelect('EXTRACT(ISODOW FROM t.transaction_date) IN (6, 7)', 'weekend')
        .addSelect(netFlowAmountSql('t'), 'total')
        .addSelect('COUNT(*)', 'count')
        .groupBy('t.category_id')
        .addGroupBy('t.currency')
        .addGroupBy(DAY_SQL)
        .addGroupBy('EXTRACT(ISODOW FROM t.transaction_date) IN (6, 7)')
        .addGroupBy(netFlowAmountSql('t'))
        .getRawMany<WeekdayRow>(),
      this.transactionRepository
        .createQueryBuilder('t')
        .select("to_char(t.transaction_date, 'YYYY-MM')", 'month')
        .addSelect(SIDE_SQL, 'type')
        .addSelect('t.currency', 'currency')
        .addSelect(DAY_SQL, 'day')
        .addSelect(netFlowAmountSql('t'), 'total')
        .addSelect('COUNT(*)', 'count')
        .where('t.workspace_id = :workspaceId', { workspaceId })
        .andWhere('t.is_duplicate = false')
        .andWhere('t.transfer_pair_id IS NULL')
        .andWhere(flowsSql('t'))
        .andWhere('t.transaction_date >= :start', { start: flowStart })
        .andWhere('t.transaction_date <= :end', { end: month.end })
        .groupBy("to_char(t.transaction_date, 'YYYY-MM')")
        .addGroupBy(SIDE_SQL)
        .addGroupBy('t.currency')
        .addGroupBy(DAY_SQL)
        .addGroupBy(netFlowAmountSql('t'))
        .getRawMany<FlowRow>(),
      this.subscriptionRepository.find({
        // A detected one is only a guess until the person confirms it in Review.
        where: { workspaceId, status: SubscriptionStatus.ACTIVE },
        select: {
          id: true,
          amount: true,
          currency: true,
          frequency: true,
        },
      }),
      unconfirmedRowsQuery(this.transactionRepository, workspaceId)
        .andWhere('t.transactionDate >= :start', { start: month.start })
        .andWhere('t.transactionDate <= :end', { end: month.end })
        .getCount(),
    ]);

    // What was spent at each day's rate, as the dashboard; subscriptions to come at today's.
    const spent = [...merchantRows, ...weekdayRows, ...flowRows];
    const dayConvert = await loadDayConverter(
      this.exchangeRatesService,
      currency,
      spent,
      workspaceId,
    );
    const convert: BucketConvert = row =>
      convertRows(dayConvert, { ...row, amount: row.total }, currency);
    const rates = await buildRateMap(
      this.exchangeRatesService,
      subscriptions.map(item => item.currency),
      currency,
      workspaceId,
    );

    return {
      merchants: this.mergeMerchants(merchantRows, currentCounts, convert),
      previousCounts: Object.fromEntries(
        previousRows.map(row => [row.name, Number.parseInt(row.count, 10) || 0]),
      ),
      ...this.splitWeekend(weekdayRows, convert),
      cashFlow: this.cashFlow(flowRows, convert, monthStart),
      subscriptions: {
        count: subscriptions.length,
        monthlyTotal: monthlyTotalOf(subscriptions, rates),
      },
      unconfirmedRows,
      missing: dayConvert.missingFrom,
    };
  }

  /**
   * The money to fall back on today, in `currency`: everyday accounts, savings and
   * deposits, less what the cards owe, with the banks no account holds and the rows booked to no
   * account.
   */
  async reserve(workspaceId: string, currency: string): Promise<number | null> {
    // Money in a currency with no rate is not zero: the reserve is unknown, not smaller.
    return nullWhenUnrated(
      spendableBalance(this.transactionRepository, this.exchangeRatesService, workspaceId, {
        walletTypes: RESERVE_WALLET_TYPES,
        convert: async (amount, from) =>
          convertStrict(
            await buildRateMap(this.exchangeRatesService, [from], currency, workspaceId),
            amount,
            from,
          ),
      }),
    );
  }

  /** Purchases per merchant in a month. The parts of a split are one purchase. */
  private purchaseCounts(workspaceId: string, range: { start: Date; end: Date }) {
    return this.expenses(workspaceId, range)
      .andWhere(readablePrivateSql('t'), { [PRIVACY_VIEWER_PARAM]: null })
      .leftJoin('t.payee', 'payee')
      .select(MERCHANT_NAME_SQL, 'name')
      .addSelect('COUNT(DISTINCT COALESCE(t.split_group_id::text, t.id::text))', 'count')
      .groupBy(MERCHANT_NAME_SQL)
      .getRawMany<{ name: string; count: string }>();
  }

  private expenses(workspaceId: string, range: { start: Date; end: Date }) {
    return this.transactionRepository
      .createQueryBuilder('t')
      .where('t.workspace_id = :workspaceId', { workspaceId })
      .andWhere(spendingSideSql('t'))
      .andWhere('t.is_duplicate = false')
      .andWhere('t.transfer_pair_id IS NULL')
      .andWhere(flowsSql('t'))
      .andWhere('t.transaction_date >= :start', { start: range.start })
      .andWhere('t.transaction_date <= :end', { end: range.end });
  }

  /** One row per merchant, filed under the category that carried most of its money. */
  private mergeMerchants(
    rows: MerchantRow[],
    counts: Array<{ name: string; count: string }>,
    convert: BucketConvert,
  ): MerchantMonth[] {
    const byName = new Map<
      string,
      {
        total: number;
        byCategory: Map<string | null, number>;
        byBankName: Map<string, number>;
      }
    >();
    for (const row of rows) {
      const entry = byName.get(row.name) ?? {
        total: 0,
        byCategory: new Map(),
        byBankName: new Map(),
      };
      const amount = convert(row);
      entry.total += amount;
      entry.byCategory.set(row.categoryId, (entry.byCategory.get(row.categoryId) ?? 0) + amount);
      entry.byBankName.set(row.bankName, (entry.byBankName.get(row.bankName) ?? 0) + amount);
      byName.set(row.name, entry);
    }
    const countOf = new Map(counts.map(row => [row.name, Number.parseInt(row.count, 10) || 0]));
    return [...byName].map(([name, entry]) => ({
      name,
      bankName: [...entry.byBankName].sort((a, b) => b[1] - a[1])[0]?.[0] ?? name,
      categoryId: [...entry.byCategory].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      count: countOf.get(name) ?? 0,
      total: roundToScale(entry.total),
    }));
  }

  private splitWeekend(
    rows: WeekdayRow[],
    convert: BucketConvert,
  ): Pick<StoicBehavior, 'weekendByCategory' | 'totalByCategory'> {
    const weekendByCategory: Record<string, number> = {};
    const totalByCategory: Record<string, number> = {};
    for (const row of rows) {
      const key = row.categoryId ?? 'none';
      const amount = convert(row);
      totalByCategory[key] = roundToScale((totalByCategory[key] ?? 0) + amount);
      if (row.weekend === true || String(row.weekend) === 'true') {
        weekendByCategory[key] = roundToScale((weekendByCategory[key] ?? 0) + amount);
      }
    }
    return { weekendByCategory, totalByCategory };
  }

  private cashFlow(rows: FlowRow[], convert: BucketConvert, monthStart: Date): CashFlowMonth[] {
    return Array.from({ length: CASH_FLOW_MONTHS }, (_, monthsAgo) => {
      const key = toMonthKey(
        new Date(monthStart.getFullYear(), monthStart.getMonth() - monthsAgo, 1),
      );
      const sum = (type: TransactionType) =>
        roundToScale(
          rows
            .filter(row => row.month === key && row.type === type)
            .reduce((total, row) => total + convert(row), 0),
        );
      return {
        month: key,
        income: sum(TransactionType.INCOME),
        expense: sum(TransactionType.EXPENSE),
      };
    });
  }
}
