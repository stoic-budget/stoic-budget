import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { netFlowAmountSql, refundSql } from '../../common/utils/counted-transactions.util';
import { canSeeTag } from '../../common/utils/tag-privacy.util';
import { clockToday } from '../../common/utils/workspace-clock.util';
import type { TagSummary } from '../../contracts';
import { Category } from '../../entities/category.entity';
import { Payee } from '../../entities/payee.entity';
import { Tag } from '../../entities/tag.entity';
import { Transaction, TransactionType } from '../../entities/transaction.entity';
import { convertRows, loadDayConverter, wasLeftOut } from '../exchange-rates/day-converter';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { normalizeCurrency } from '../goals/goal-money.util';
import { countedFlowsQuery, perTag } from '../reports/tag-flows.util';
import { WorkspaceCurrencyService } from '../workspaces/workspace-currency.service';
import { summarizeTag } from './tag-summary.util';
import { tagView } from './tag-view';

interface RawRow {
  day: string;
  type: TransactionType;
  currency: string | null;
  categoryId: string | null;
  payeeId: string | null;
  count: string;
  purchases: string;
  amount: string;
}

/**
 * The tag page: everything a tag ever counted, read through the same query
 * and the same conversion as Reports' By tag, so the page and the report show
 * one total for the same days. Reports' By tag does not net refunds, so
 * neither does this page: money back on a trip is received, and lowers the net.
 */
@Injectable()
export class TagSummaryService {
  constructor(
    @InjectRepository(Tag)
    private readonly tagRepository: Repository<Tag>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly exchangeRates: ExchangeRatesService,
    private readonly workspaceCurrency: WorkspaceCurrencyService,
  ) {}

  async summary(
    workspaceId: string,
    tagId: string,
    viewerMemberId: string | null,
  ): Promise<TagSummary> {
    const tag = await this.tagRepository.findOne({ where: { id: tagId, workspaceId } });
    // Another member's private tag is "not found", the same answer as another workspace's.
    if (!(tag && canSeeTag(tag, viewerMemberId))) {
      throw new NotFoundException(appError('STORAGE_TAG_NOT_FOUND'));
    }

    const raw = await perTag(
      countedFlowsQuery(this.transactionRepository, workspaceId, viewerMemberId),
    )
      .andWhere('tp.tag_id = :tagId', { tagId })
      .andWhere('t.transaction_type IN (:...types)', {
        types: [TransactionType.INCOME, TransactionType.EXPENSE],
      })
      .select(`to_char(t.transaction_date, 'YYYY-MM-DD')`, 'day')
      .addSelect(
        `(CASE WHEN ${refundSql('t')} THEN 'expense' ELSE t.transaction_type::text END)`,
        'type',
      )
      .addSelect('t.currency', 'currency')
      .addSelect('t.category_id', 'categoryId')
      .addSelect('t.payee_id', 'payeeId')
      .addSelect('COUNT(*)', 'count') // The amount Reports' By tag sums; rows sharing one are a bucket, each converted on its own.
      .addSelect(netFlowAmountSql('t'), 'amount')
      .addSelect(`COUNT(*) FILTER (WHERE NOT ${refundSql('t')})`, 'purchases')
      .groupBy('1')
      .addGroupBy('2')
      .addGroupBy('3')
      .addGroupBy('4')
      .addGroupBy('5')
      .addGroupBy('7')
      .getRawMany<RawRow>();

    const target = normalizeCurrency(await this.workspaceCurrency.resolve(workspaceId));
    // Each row at its own day's rate, as Reports' By tag does.
    const convert = await loadDayConverter(
      this.exchangeRates,
      target,
      raw.map(row => ({ currency: normalizeCurrency(row.currency ?? target), day: row.day })),
      workspaceId,
    );
    const rows = raw.map(row => {
      const currency = normalizeCurrency(row.currency ?? target);
      return {
        day: row.day,
        type: row.type === TransactionType.INCOME ? ('income' as const) : ('expense' as const),
        categoryId: row.categoryId,
        payeeId: row.payeeId,
        count: Number(row.purchases),
        amount: convertRows(
          convert,
          { amount: row.amount, count: row.count, currency, day: row.day },
          target,
        ),
      };
    });
    const missingRates = new Set(convert.missing);
    const unratedMonths = new Set(
      raw.flatMap((row, index) => {
        const own = { amount: row.amount, currency: normalizeCurrency(row.currency ?? target) };
        return wasLeftOut(convert, own, rows[index].amount) ? [row.day.slice(0, 7)] : [];
      }),
    );

    const categoryIds = [...new Set(rows.flatMap(row => (row.categoryId ? [row.categoryId] : [])))];
    const payeeIds = [...new Set(rows.flatMap(row => (row.payeeId ? [row.payeeId] : [])))];
    const [categories, payees] = await Promise.all([
      categoryIds.length
        ? this.tagRepository.manager.find(Category, {
            where: { id: In(categoryIds), workspaceId },
            select: { id: true, name: true },
          })
        : [],
      payeeIds.length
        ? this.tagRepository.manager.find(Payee, {
            where: { id: In(payeeIds), workspaceId },
            select: { id: true, name: true },
          })
        : [],
    ]);

    const figures = summarizeTag(
      rows,
      {
        categories: new Map(categories.map(category => [category.id, category.name])),
        payees: new Map(payees.map(payee => [payee.id, payee.name])),
      },
      await clockToday(this.tagRepository, workspaceId),
      target,
    );
    // No rate, no total: the three headline sums wait for the rate.
    const unrated = missingRates.size > 0;
    // Which side is larger cannot be told with a row left out, so neither can what hangs off it.
    const noSide = unrated && new Set(rows.map(row => row.type)).size > 1;
    return {
      tag: tagView(tag),
      currency: target,
      ...figures,
      spent: unrated ? null : figures.spent,
      received: unrated ? null : figures.received,
      net: unrated ? null : figures.net,
      // A month, a split or a ranking without the unrated rows would read as the whole.
      months: figures.months.map(entry => ({
        ...entry,
        amount: unratedMonths.has(entry.month) ? null : entry.amount,
      })),
      ...(unrated ? { categories: [], topPayees: [], years: [] } : {}),
      ...(noSide ? { direction: null, months: [], longestGapDays: null } : {}),
      missingRates: [...missingRates].sort(),
    };
  }
}
