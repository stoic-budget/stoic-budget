import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import {
  flowsSql,
  netFlowAmountSql,
  spendingSideSql,
} from '../../../common/utils/counted-transactions.util';
import { roundOrNull } from '../../../common/utils/money.util';
import { clockDate } from '../../../common/utils/workspace-clock.util';
import { Budget } from '../../../entities/budget.entity';
import { Category, CategoryType, StoicClass } from '../../../entities/category.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { Workspace } from '../../../entities/workspace.entity';
import {
  convertRows,
  DAY_SQL,
  type DayRow,
  loadDayConverter,
  wasLeftOut,
} from '../../exchange-rates/day-converter';
import { ExchangeRatesService } from '../../exchange-rates/exchange-rates.service';
import { earliestMissing } from '../../exchange-rates/missing-days';
import {
  buildRateMap,
  convertWith,
  normalizeCurrency,
  ratesMissing,
  toDateOnly,
} from '../../goals/goal-money.util';
import {
  computeMonthRange,
  normalizeLimitToMonth,
  overlapsWindow,
  toMonthKey,
} from '../budget-period.util';
import { suggestHelpsOthers, suggestStoicClass } from './stoic-classifier';

export const STOIC_CLASSES: readonly StoicClass[] = [
  StoicClass.NECESSITY,
  StoicClass.WORK,
  StoicClass.VIRTUE,
  StoicClass.LEISURE,
];

/**
 * Spending or limits per class; `unclassified` holds what no class claims. `V` is `number` once
 * `missing` is empty; otherwise a figure holding a row or a limit with no rate is null.
 */
export type StoicTotals<V = number> = Record<StoicClass | 'unclassified', V>;

export interface StoicMonth<V = number> {
  /** `YYYY-MM`. */
  month: string;
  /** 0 is the current, still running month. */
  monthsAgo: number;
  /** Budget limits active that month, normalized to a month — what the user meant to spend. */
  intended: StoicTotals<V>;
  /** Expenses that month — what actually happened. */
  actual: StoicTotals<V>;
  /** Budgeted categories whose spending went past their monthly limit. */
  overBudgetCategoryIds: string[];
  /** Spending per category id that month. */
  spentByCategory: Record<string, V>;
  /** Monthly-normalized limit per budgeted category id active that month. */
  limitByCategory: Record<string, V>;
}

export interface StoicCategory<V = number> {
  id: string;
  name: string;
  parentId: string | null;
  /** The class the ledger uses: the user's, else the parent's, else a suggestion. */
  stoicClass: StoicClass | null;
  source: 'user' | 'suggested' | null;
  /** Whether this money goes to others: the user's word, else the parent's, else a guess. */
  helpsOthers: boolean;
  /** 'user' when someone decided, 'suggested' when it is only the name. */
  helpsOthersSource: 'user' | 'suggested';
  /** Spent in the current month. */
  spent: V;
  /** Whether anything was spent in it over the whole window. */
  active: boolean;
  budgeted: boolean;
}

export interface StoicBalance<V = number> {
  /** Workspace currency every amount here is converted to. */
  currency: string;
  /** Currencies with no rate; the figures that would hold their money are null. */
  missing: Array<{ currency: string; firstDay: string }>;
  /** Newest first; index 0 is the current month. */
  months: StoicMonth<V>[];
  categories: StoicCategory<V>[];
}

/** A figure read back, possibly unknown (`null`). */
type Figure = number | null;

/** Adds to a figure; a part with no rate leaves the whole unknown. */
const plus = (total: Figure | undefined, part: Figure): Figure =>
  total === null || part === null ? null : (total ?? 0) + part;

const emptyTotals = (): StoicTotals<Figure> => ({
  [StoicClass.NECESSITY]: 0,
  [StoicClass.WORK]: 0,
  [StoicClass.VIRTUE]: 0,
  [StoicClass.LEISURE]: 0,
  unclassified: 0,
});

/**
 * Splits a workspace's plan (budget limits) and its reality (expenses) into
 * the four Stoic classes, month by month. The Budgets page draws it and the
 * Stoic advice reads it, so both judge by the same numbers.
 *
 * History is recomputed from transactions rather than stored. The price is
 * that intent for a past month is read from today's budgets, filtered to the
 * ones that already existed and were in their window then — a limit that was
 * changed since is judged at its new value.
 */
@Injectable()
export class StoicLedgerService {
  constructor(
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
    @InjectRepository(Budget)
    private readonly budgetRepository: Repository<Budget>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    private readonly exchangeRatesService: ExchangeRatesService,
  ) {}

  async monthlyBalance(workspaceId: string, months = 6, at?: Date): Promise<StoicBalance<Figure>> {
    const now = at ?? (await clockDate(this.categoryRepository, workspaceId));
    const monthRanges = Array.from({ length: months }, (_, monthsAgo) => {
      const range = computeMonthRange(new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1));
      return { monthsAgo, key: toMonthKey(range.start), range };
    });

    const currency = await this.workspaceCurrency(workspaceId);
    const [categories, budgets, spent] = await Promise.all([
      this.categoryRepository.find({
        where: { workspaceId, type: CategoryType.EXPENSE },
        select: {
          id: true,
          name: true,
          parentId: true,
          stoicClass: true,
          helpsOthers: true,
        },
      }),
      this.budgetRepository.find({ where: { workspaceId } }),
      this.loadSpending(
        workspaceId,
        currency,
        monthRanges[months - 1].range.start,
        monthRanges[0].range.end,
      ),
    ]);
    const spending = spent.byMonth;
    const budgetRates = await buildRateMap(
      this.exchangeRatesService,
      budgets.map(budget => budget.currency),
      currency,
      workspaceId,
    );

    const classOf = this.resolveClasses(categories);
    const budgetedIds = new Set(budgets.map(budget => budget.categoryId));
    const currentKey = monthRanges[0].key;
    // `createdAt` is an instant: read on the server's UTC calendar, 01:00 on 1 November in Tokyo
    // is still 31 October, a month the budget never had. Its day is the workspace's.
    const createdOn = await Promise.all(
      budgets.map(({ createdAt }) =>
        clockDate(this.categoryRepository, workspaceId, new Date(createdAt)),
      ),
    );

    const result: StoicMonth<Figure>[] = monthRanges.map(({ monthsAgo, key, range }) => {
      const intended = emptyTotals();
      const limitByCategory = new Map<string, Figure>();
      const nextMonthStart = new Date(range.start.getFullYear(), range.start.getMonth() + 1, 1);
      for (const [index, budget] of budgets.entries()) {
        // A limit set in October says nothing about what was meant in August.
        const existedThatMonth = createdOn[index].getTime() < nextMonthStart.getTime();
        if (!(existedThatMonth && overlapsWindow(range, budget))) {
          continue;
        }
        const monthly = budgetRates.has(normalizeCurrency(budget.currency))
          ? normalizeLimitToMonth(
              convertWith(budgetRates, budget.limitAmount, budget.currency),
              budget.periodType,
            )
          : null;
        const group = classOf.get(budget.categoryId)?.stoicClass ?? 'unclassified';
        intended[group] = plus(intended[group], monthly);
        limitByCategory.set(
          budget.categoryId,
          plus(limitByCategory.get(budget.categoryId), monthly),
        );
      }

      const actual = emptyTotals();
      const monthSpending = spending.get(key) ?? new Map<string, Figure>();
      for (const [categoryId, total] of monthSpending) {
        const group = classOf.get(categoryId)?.stoicClass ?? 'unclassified';
        actual[group] = plus(actual[group], total);
      }

      const overBudgetCategoryIds = [...limitByCategory]
        // Over or not cannot be told while either side is unknown.
        .filter(([categoryId, limit]) => {
          const spent = monthSpending.has(categoryId) ? monthSpending.get(categoryId) : 0;
          return limit !== null && spent != null && limit > 0 && spent > limit;
        })
        .map(([categoryId]) => categoryId);

      return {
        month: key,
        monthsAgo,
        intended: roundTotals(intended),
        actual: roundTotals(actual),
        overBudgetCategoryIds,
        spentByCategory: roundRecord(monthSpending),
        limitByCategory: roundRecord(limitByCategory),
      };
    });

    const currentSpending = spending.get(currentKey) ?? new Map<string, Figure>();
    const byId = new Map(categories.map(category => [category.id, category]));
    const today = toDateOnly(now);
    return {
      currency,
      missing: earliestMissing([
        ...ratesMissing(
          budgetRates,
          budgets.map(budget => budget.currency),
        ).map(code => ({ currency: code, firstDay: today })),
        ...spent.missingFrom,
      ]),
      months: result,
      categories: categories.map(category => ({
        ...this.resolveHelpsOthers(category, byId),
        id: category.id,
        name: category.name,
        parentId: category.parentId,
        stoicClass: classOf.get(category.id)?.stoicClass ?? null,
        source: classOf.get(category.id)?.source ?? null,
        spent: roundOrNull(currentSpending.has(category.id) ? currentSpending.get(category.id) : 0),
        // Spending with no figure is still spending.
        active: [...spending.values()].some(
          month => month.get(category.id) === null || (month.get(category.id) ?? 0) > 0,
        ),
        budgeted: budgetedIds.has(category.id),
      })),
    };
  }

  /**
   * A category the user judged keeps their class; a subcategory the user did
   * not judge inherits its parent's decision before any name-based guess, so
   * judging "Entertainment" once covers everything filed under it.
   */
  private resolveClasses(
    categories: Array<Pick<Category, 'id' | 'name' | 'parentId' | 'stoicClass'>>,
  ): Map<string, { stoicClass: StoicClass | null; source: StoicCategory['source'] }> {
    const byId = new Map(categories.map(category => [category.id, category]));
    const resolved = new Map<
      string,
      { stoicClass: StoicClass | null; source: StoicCategory['source'] }
    >();

    for (const category of categories) {
      const parent = category.parentId ? byId.get(category.parentId) : undefined;
      const userClass = category.stoicClass ?? parent?.stoicClass ?? null;
      if (userClass) {
        resolved.set(category.id, { stoicClass: userClass, source: 'user' });
        continue;
      }
      const suggested = suggestStoicClass(category.name) ?? suggestStoicClass(parent?.name);
      resolved.set(category.id, { stoicClass: suggested, source: suggested ? 'suggested' : null });
    }
    return resolved;
  }

  private resolveHelpsOthers(
    category: Pick<Category, 'name' | 'parentId' | 'helpsOthers'>,
    byId: Map<string, Pick<Category, 'name' | 'helpsOthers'>>,
  ): Pick<StoicCategory, 'helpsOthers' | 'helpsOthersSource'> {
    const parent = category.parentId ? byId.get(category.parentId) : undefined;
    const decided = category.helpsOthers ?? parent?.helpsOthers ?? null;
    if (decided !== null) {
      return { helpsOthers: decided, helpsOthersSource: 'user' };
    }
    return {
      helpsOthers: suggestHelpsOthers(category.name) || suggestHelpsOthers(parent?.name),
      helpsOthersSource: 'suggested',
    };
  }

  /** The workspace's currency, the same fallback the dashboard and goals use. */
  private async workspaceCurrency(workspaceId: string): Promise<string> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      select: {
        id: true,
        currency: true,
      },
    });
    return normalizeCurrency(workspace?.currency);
  }

  /**
   * Expenses per month key, then per category, in the workspace currency.
   * Duplicates never count.
   */
  private async loadSpending(
    workspaceId: string,
    currency: string,
    start: Date,
    end: Date,
  ): Promise<{
    byMonth: Map<string, Map<string, Figure>>;
    missingFrom: Array<{ currency: string; firstDay: string }>;
  }> {
    const rows = await this.transactionRepository
      .createQueryBuilder('t')
      .select('t.category_id', 'categoryId')
      .addSelect("to_char(t.transaction_date, 'YYYY-MM')", 'month')
      .addSelect('t.currency', 'currency')
      .addSelect(DAY_SQL, 'day')
      // Rows sharing an amount are a bucket: each converts and rounds on its own, then they add.
      .addSelect(netFlowAmountSql('t'), 'total')
      .addSelect('COUNT(*)', 'count')
      .where('t.workspace_id = :workspaceId', { workspaceId })
      .andWhere(spendingSideSql('t'))
      .andWhere('t.category_id IS NOT NULL')
      .andWhere('t.transaction_date >= :start', { start })
      .andWhere('t.transaction_date <= :end', { end })
      .andWhere('t.is_duplicate = false')
      .andWhere('t.transfer_pair_id IS NULL')
      .andWhere(flowsSql('t'))
      .groupBy('t.category_id')
      .addGroupBy("to_char(t.transaction_date, 'YYYY-MM')")
      .addGroupBy('t.currency')
      .addGroupBy(DAY_SQL)
      .addGroupBy(netFlowAmountSql('t'))
      .getRawMany<DayRow<'categoryId' | 'month' | 'total' | 'count'>>();
    // Each day at its own rate, as the budget cards on the same page.
    const convert = await loadDayConverter(this.exchangeRatesService, currency, rows, workspaceId);

    const byMonth = new Map<string, Map<string, Figure>>();
    for (const row of rows) {
      const month = byMonth.get(row.month) ?? new Map<string, Figure>();
      const converted = convertRows(convert, { ...row, amount: row.total }, currency);
      const left = wasLeftOut(convert, { amount: row.total, currency: row.currency }, converted);
      month.set(row.categoryId, plus(month.get(row.categoryId), left ? null : converted));
      byMonth.set(row.month, month);
    }
    return { byMonth, missingFrom: convert.missingFrom };
  }
}

// not money: the core's rounding over a record, no arithmetic of its own
function roundTotals(totals: StoicTotals<Figure>): StoicTotals<Figure> {
  return Object.fromEntries(
    Object.entries(totals).map(([key, value]) => [key, roundOrNull(value)]),
  ) as StoicTotals<Figure>;
}

// not money: the core's rounding over a record, no arithmetic of its own
function roundRecord(values: Map<string, Figure>): Record<string, Figure> {
  return Object.fromEntries([...values].map(([key, value]) => [key, roundOrNull(value)]));
}
