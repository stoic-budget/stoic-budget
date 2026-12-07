import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { assertFound } from '../../common/utils/assert-found.util';
import {
  flowAmountSql,
  flowsSql,
  netFlowAmountSql,
  spendingSideSql,
} from '../../common/utils/counted-transactions.util';
import { roundToScale } from '../../common/utils/money.util';
import { netRefunds } from '../../common/utils/net-refunds.util';
import { PRIVACY_VIEWER_PARAM, redactedSql } from '../../common/utils/transaction-privacy.util';
import type {
  GoalFlowBudget,
  GoalFlowLink,
  GoalFlowNode,
  GoalFlowNodeKind,
  GoalFlowResponse,
} from '../../contracts';
import { Goal } from '../../entities';
import { Budget } from '../../entities/budget.entity';
import type { Category } from '../../entities/category.entity';
import { DataEntry, DataEntryType } from '../../entities/data-entry.entity';
import { Transaction, TransactionType } from '../../entities/transaction.entity';
import { Workspace } from '../../entities/workspace.entity';
import {
  clampToWindow,
  computePeriodRange,
  normalizeLimitToMonth,
  overlapsWindow,
  resolveMonth,
} from '../budgets/budget-period.util';
import { CategoriesService } from '../categories/categories.service';
import {
  convertRows,
  DAY_SQL,
  type DayConvert,
  type DayRow,
  loadDayConverter,
} from '../exchange-rates/day-converter';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { PayPeriodService, type ResolvedPayPeriod } from '../pay-period/pay-period.service';
import {
  buildRateMap,
  convertWith,
  normalizeCurrency,
  toDateOnly,
  toNumber,
} from './goal-money.util';
import { GoalProgressService } from './goal-progress.service';

/**
 * How many merchants a category shows before the tail is rolled up. A sankey
 * stops being readable well before the long tail ends.
 */
const MERCHANTS_PER_CATEGORY = 5;

export type { GoalFlowBudget, GoalFlowLink, GoalFlowNode, GoalFlowNodeKind, GoalFlowResponse };

type CategoryTotalRow = DayRow<'categoryId' | 'total' | 'count'>;
type MerchantTotalRow = DayRow<'categoryId' | 'total' | 'count'> & { merchant: string | null };

/**
 * Reads a goal as a plan-versus-actual tree: the goal, the budgets declared for
 * it, the categories those budgets govern, and the merchants the money actually
 * reached.
 *
 * Two deliberate departures from BudgetsService.computeSpending, which this
 * would otherwise mirror:
 *
 *  - spending rolls up through a category's descendants, not just its exact id,
 *    so a purchase filed under a subcategory still counts against its budget;
 *  - amounts are converted into the workspace currency instead of summed raw
 *    across whatever currencies the rows happen to carry.
 *
 * The transaction filters, though, match the budgets page rather than the
 * dashboard (no statement join, no status gate) — this screen sits next to
 * /budgets and has to agree with it.
 */
@Injectable()
export class GoalFlowService {
  constructor(
    @InjectRepository(Goal)
    private readonly goalRepository: Repository<Goal>,
    private readonly progressService: GoalProgressService,
    @InjectRepository(Budget)
    private readonly budgetRepository: Repository<Budget>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(DataEntry)
    private readonly dataEntryRepository: Repository<DataEntry>,
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    private readonly categoriesService: CategoriesService,
    private readonly exchangeRatesService: ExchangeRatesService,
    @Optional() private readonly payPeriods?: PayPeriodService,
  ) {}

  async getFlow(
    goalId: string,
    workspaceId: string,
    month: string | undefined,
    now = new Date(),
    viewerMemberId: string | null = null,
  ): Promise<GoalFlowResponse> {
    const goal = await this.goalRepository.findOne({ where: { id: goalId, workspaceId } });
    assertFound(goal, 'Goal');

    const payPeriod = await this.payPeriods?.contextFor(workspaceId);
    const { key, anchor, window } = resolveMonth(month, now, payPeriod);
    const currency = await this.getWorkspaceCurrency(workspaceId);

    const [allBudgets, progress] = await Promise.all([
      this.budgetRepository.find({
        where: { workspaceId, goalId },
        relations: {
          category: true,
        },
        order: { name: 'ASC' },
      }),
      this.progressService.progress(workspaceId, [goal]),
    ]);
    const contributed = progress.get(goal.id)?.amount ?? 0;

    // A budget that had ended before this month, or has not started yet, is not
    // part of the month's plan — drawing its limit would inflate `plannedTotal`
    // with money nobody intends to spend.
    const budgets = allBudgets.filter(budget => overlapsWindow(window, budget));

    const { descendants, names: categoryNames } = await this.resolveDescendants(
      workspaceId,
      budgets.map(budget => budget.categoryId),
    );
    const everyCategoryId = [...new Set([...descendants.values()].flat())];

    const [categoryRows, merchantRows, cash] = await Promise.all([
      this.loadCategoryTotals(workspaceId, everyCategoryId, window),
      this.loadMerchantTotals(workspaceId, everyCategoryId, window, viewerMemberId),
      this.loadCashTotal(workspaceId, window),
    ]);

    // Limits are a plan, at today's rate; what was spent converts at each day's rate, as /budgets.
    const rates = await buildRateMap(
      this.exchangeRatesService,
      budgets.map(budget => budget.currency),
      currency,
      workspaceId,
    );
    const convert = (amount: string | number, from: string): number =>
      convertWith(rates, amount, from);
    const spent = await loadDayConverter(
      this.exchangeRatesService,
      currency,
      [...categoryRows, ...merchantRows, ...cash.rows],
      workspaceId,
    );

    const nativeActuals = await this.loadNativeActuals(
      workspaceId,
      budgets,
      descendants,
      { anchor, payPeriod },
      currency,
    );

    const targetAmount = toNumber(goal.targetAmount);
    const nodes: GoalFlowNode[] = [];
    const links: GoalFlowLink[] = [];
    const flowBudgets: GoalFlowBudget[] = [];

    const goalNodeId = `goal:${goal.id}`;
    let plannedTotal = 0;
    let actualTotal = 0;

    for (const budget of budgets) {
      const categoryIds = descendants.get(budget.categoryId) ?? [budget.categoryId];
      const plannedMonthly = normalizeLimitToMonth(
        convert(budget.limitAmount, budget.currency),
        budget.periodType,
      );

      const categoryNodes = this.buildCategoryNodes(
        budget,
        categoryIds,
        categoryNames,
        categoryRows,
        merchantRows,
        spent,
        currency,
      );
      const budgetActual = categoryNodes.reduce((sum, entry) => sum + entry.node.actual, 0);

      plannedTotal += plannedMonthly;
      actualTotal += budgetActual;

      const budgetNodeId = `budget:${budget.id}`;
      nodes.push({
        id: budgetNodeId,
        kind: 'budget',
        name: budget.name,
        planned: roundToScale(plannedMonthly),
        actual: roundToScale(budgetActual),
        color: budget.category?.color ?? null,
      });
      // A budget with no spending still gets an edge, otherwise an untouched
      // limit vanishes from the picture instead of reading as unused.
      links.push({ source: goalNodeId, target: budgetNodeId, value: roundToScale(budgetActual) });

      for (const entry of categoryNodes) {
        nodes.push(entry.node);
        links.push({
          source: budgetNodeId,
          target: entry.node.id,
          value: entry.node.actual,
        });
        for (const leaf of entry.merchants) {
          nodes.push(leaf);
          links.push({ source: entry.node.id, target: leaf.id, value: leaf.actual });
        }
      }

      const native = nativeActuals.get(budget.id);
      const limitAmount = toNumber(budget.limitAmount);
      flowBudgets.push({
        id: budget.id,
        name: budget.name,
        periodType: budget.periodType,
        limitAmount,
        limitCurrency: budget.currency,
        plannedMonthly: roundToScale(plannedMonthly),
        actualMonthly: roundToScale(budgetActual),
        nativePeriod: {
          start: toDateOnly(native?.start ?? window.start),
          end: toDateOnly(native?.end ?? window.end),
          actual: roundToScale(native?.actual ?? 0),
        },
        percentUsed: plannedMonthly > 0 ? roundToScale((budgetActual / plannedMonthly) * 100) : 0,
        category: budget.category
          ? {
              id: budget.category.id,
              name: budget.category.name,
              color: budget.category.color ?? null,
              icon: budget.category.icon ?? null,
            }
          : null,
      });
    }

    nodes.unshift({
      id: goalNodeId,
      kind: 'goal',
      name: goal.name,
      planned: roundToScale(plannedTotal),
      actual: roundToScale(actualTotal),
      color: null,
    });

    return {
      goal: {
        id: goal.id,
        name: goal.name,
        targetAmount,
        currentAmount: roundToScale(contributed),
        remaining: roundToScale(Math.max(targetAmount - contributed, 0)),
        targetDate: goal.targetDate,
      },
      month: key,
      currency,
      plannedTotal: roundToScale(plannedTotal),
      actualTotal: roundToScale(actualTotal),
      variance: roundToScale(actualTotal - plannedTotal),
      nodes,
      links,
      budgets: flowBudgets,
      excluded: {
        cashAmount: roundToScale(
          cash.rows.reduce((sum, row) => sum + spent(row.total, row.currency, row.day), 0),
        ),
        cashEntryCount: cash.count,
      },
    };
  }

  /**
   * Splits one budget's spending into category nodes and their merchant leaves.
   * The tail past MERCHANTS_PER_CATEGORY collapses into a single "other" node so
   * the total still adds up.
   */
  private buildCategoryNodes(
    budget: Budget,
    categoryIds: string[],
    categoryNames: Map<string, string>,
    categoryRows: CategoryTotalRow[],
    merchantRows: MerchantTotalRow[],
    convert: DayConvert,
    currency: string,
  ): Array<{ node: GoalFlowNode; merchants: GoalFlowNode[] }> {
    const wanted = new Set(categoryIds);
    const totals = new Map<string, number>();
    for (const row of categoryRows) {
      if (!wanted.has(row.categoryId)) {
        continue;
      }
      totals.set(
        row.categoryId,
        (totals.get(row.categoryId) ?? 0) +
          convertRows(convert, { ...row, amount: row.total }, currency),
      );
    }

    const merchantsByCategory = new Map<string, Map<string, number>>();
    for (const row of merchantRows) {
      if (!(wanted.has(row.categoryId) && row.merchant)) {
        continue;
      }
      const bucket = merchantsByCategory.get(row.categoryId) ?? new Map<string, number>();
      const amount = convertRows(convert, { ...row, amount: row.total }, currency);
      bucket.set(row.merchant, (bucket.get(row.merchant) ?? 0) + amount);
      merchantsByCategory.set(row.categoryId, bucket);
    }

    return [...totals.entries()]
      .filter(([, amount]) => amount > 0)
      .sort(([, a], [, b]) => b - a)
      .map(([categoryId, amount]) => {
        const nodeId = `category:${categoryId}`;
        const isBudgetCategory = categoryId === budget.categoryId;
        return {
          node: {
            id: nodeId,
            kind: 'category' as const,
            name: categoryNames.get(categoryId) ?? budget.category?.name ?? budget.name,
            planned: null,
            actual: roundToScale(amount),
            color: isBudgetCategory ? (budget.category?.color ?? null) : null,
          },
          merchants: this.buildMerchantNodes(
            categoryId,
            merchantsByCategory.get(categoryId) ?? new Map(),
          ),
        };
      });
  }

  private buildMerchantNodes(categoryId: string, totals: Map<string, number>): GoalFlowNode[] {
    // A refund at one merchant lowers the biggest ones, so the nodes add up to the category.
    const sorted = netRefunds(
      [...totals.entries()].map(([merchant, amount]) => ({ merchant, amount })),
    )
      .sort((a, b) => b.amount - a.amount)
      .map(({ merchant, amount }) => [merchant, amount] as const);

    const head = sorted.slice(0, MERCHANTS_PER_CATEGORY).map(([merchant, amount]) => ({
      id: `merchant:${categoryId}:${merchant}`,
      kind: 'merchant' as const,
      name: merchant,
      planned: null,
      actual: roundToScale(amount),
      color: null,
    }));

    const tail = sorted.slice(MERCHANTS_PER_CATEGORY);
    if (tail.length === 0) {
      return head;
    }

    return [
      ...head,
      {
        id: `other:${categoryId}`,
        kind: 'other' as const,
        // Deliberately unnamed: the client labels the rollup in its own locale,
        // the way the dashboard's `isOther` category does.
        name: '',
        planned: null,
        actual: roundToScale(tail.reduce((sum, [, amount]) => sum + amount, 0)),
        color: null,
        mergedCount: tail.length,
      },
    ];
  }

  /**
   * Expands each budget category into itself plus every descendant, and returns
   * the names alongside so nothing has to be looked up again per node.
   *
   * CategoriesService.findAll is a flat, hour-cached read, so the tree is walked
   * in memory rather than with a recursive query. The result is returned rather
   * than stashed on the service: this is a singleton, and two workspaces reading
   * at once must not see each other's categories.
   */
  private async resolveDescendants(
    workspaceId: string,
    categoryIds: string[],
  ): Promise<{ descendants: Map<string, string[]>; names: Map<string, string> }> {
    const result = new Map<string, string[]>();
    if (categoryIds.length === 0) {
      return { descendants: result, names: new Map() };
    }

    const categories = (await this.categoriesService.findAll(workspaceId)) as Category[];
    const names = new Map(categories.map(category => [category.id, category.name]));

    const childrenOf = new Map<string, string[]>();
    for (const category of categories) {
      if (!category.parentId) {
        continue;
      }
      childrenOf.set(category.parentId, [
        ...(childrenOf.get(category.parentId) ?? []),
        category.id,
      ]);
    }

    for (const rootId of categoryIds) {
      const collected: string[] = [];
      const queue = [rootId];
      const seen = new Set<string>();
      while (queue.length > 0) {
        const current = queue.shift() as string;
        if (seen.has(current)) {
          continue;
        }
        seen.add(current);
        collected.push(current);
        queue.push(...(childrenOf.get(current) ?? []));
      }
      result.set(rootId, collected);
    }

    return { descendants: result, names };
  }

  private async loadCategoryTotals(
    workspaceId: string,
    categoryIds: string[],
    window: { start: Date; end: Date },
  ): Promise<CategoryTotalRow[]> {
    if (categoryIds.length === 0) {
      return [];
    }

    return (
      this.expenseQuery(workspaceId, categoryIds, window)
        .select('t.category_id', 'categoryId')
        .addSelect('t.currency', 'currency')
        .addSelect(DAY_SQL, 'day')
        // Rows sharing an amount are one bucket with a count: each converts and rounds on its own.
        .addSelect(netFlowAmountSql('t'), 'total')
        .addSelect('COUNT(*)', 'count')
        .groupBy('t.category_id')
        .addGroupBy('t.currency')
        .addGroupBy(DAY_SQL)
        .addGroupBy(netFlowAmountSql('t'))
        .getRawMany<CategoryTotalRow>()
    );
  }

  private async loadMerchantTotals(
    workspaceId: string,
    categoryIds: string[],
    window: { start: Date; end: Date },
    viewerMemberId: string | null,
  ): Promise<MerchantTotalRow[]> {
    if (categoryIds.length === 0) {
      return [];
    }

    // Same merchant key as subscription detection: the normalized vendor when
    // enrichment produced one, the raw counterparty otherwise. Another member's
    // private rows still count, under the placeholder rather than their merchant.
    const merchant = redactedSql(
      't',
      'LOWER(TRIM(COALESCE(t.vendor_normalized, t.counterparty_name)))',
    );

    return this.expenseQuery(workspaceId, categoryIds, window)
      .select('t.category_id', 'categoryId')
      .addSelect(merchant, 'merchant')
      .addSelect('t.currency', 'currency')
      .addSelect(DAY_SQL, 'day')
      .addSelect(netFlowAmountSql('t'), 'total')
      .addSelect('COUNT(*)', 'count')
      .groupBy('t.category_id')
      .addGroupBy(merchant)
      .addGroupBy('t.currency')
      .addGroupBy(DAY_SQL)
      .addGroupBy(netFlowAmountSql('t'))
      .setParameter(PRIVACY_VIEWER_PARAM, viewerMemberId)
      .getRawMany<MerchantTotalRow>();
  }

  /**
   * Each budget's spending over its own period, which is what /budgets shows.
   * Reported alongside the monthly figure so the two screens reconcile.
   *
   * Budgets are batched by period type rather than queried one by one: there
   * are only four period types, so this stays at four queries whether the goal
   * carries two budgets or twenty.
   */
  private async loadNativeActuals(
    workspaceId: string,
    budgets: Budget[],
    descendants: Map<string, string[]>,
    { anchor, payPeriod: pay }: { anchor: Date; payPeriod?: ResolvedPayPeriod },
    currency: string,
  ): Promise<Map<string, { start: Date; end: Date; actual: number }>> {
    const result = new Map<string, { start: Date; end: Date; actual: number }>();

    // Grouped by period *and* window, not period alone: two budgets of the same
    // period type but different lifetimes cover different ranges, and one shared
    // query would charge the shorter one for days outside it. Windows are rare,
    // so in practice this still collapses to one query per period type.
    const byPeriod = new Map<string, Budget[]>();
    for (const budget of budgets) {
      const key = `${budget.periodType}|${budget.startsOn ?? ''}|${budget.endsOn ?? ''}`;
      byPeriod.set(key, [...(byPeriod.get(key) ?? []), budget]);
    }

    await Promise.all(
      [...byPeriod.values()].map(async group => {
        const [first] = group;
        const period = clampToWindow(computePeriodRange(first.periodType, anchor, pay), first);
        if (!period) {
          return;
        }
        const categoryIds = [
          ...new Set(
            group.flatMap(budget => descendants.get(budget.categoryId) ?? [budget.categoryId]),
          ),
        ];
        const rows = await this.loadCategoryTotals(workspaceId, categoryIds, period);
        const convert = await loadDayConverter(
          this.exchangeRatesService,
          currency,
          rows,
          workspaceId,
        );

        for (const budget of group) {
          const wanted = new Set(descendants.get(budget.categoryId) ?? [budget.categoryId]);
          const actual = rows
            .filter(row => wanted.has(row.categoryId))
            .reduce(
              (sum, row) => sum + convertRows(convert, { ...row, amount: row.total }, currency),
              0,
            );
          result.set(budget.id, { ...period, actual });
        }
      }),
    );

    return result;
  }

  private async loadCashTotal(
    workspaceId: string,
    window: { start: Date; end: Date },
  ): Promise<{ rows: DayRow<'total'>[]; count: number }> {
    const rows = await this.dataEntryRepository
      .createQueryBuilder('e')
      .select('e.currency', 'currency')
      .addSelect("TO_CHAR(e.date, 'YYYY-MM-DD')", 'day')
      .addSelect('COALESCE(SUM(ABS(e.amount)), 0)', 'total')
      .addSelect('COUNT(e.id)', 'count')
      .where('e.workspace_id = :workspaceId', { workspaceId })
      .andWhere('e.type = :type', { type: DataEntryType.CASH })
      .andWhere('e.date >= :start', { start: toDateOnly(window.start) })
      .andWhere('e.date <= :end', { end: toDateOnly(window.end) })
      .groupBy('e.currency')
      .addGroupBy("TO_CHAR(e.date, 'YYYY-MM-DD')")
      .getRawMany<DayRow<'total' | 'count'>>();

    return {
      rows,
      count: rows.reduce((sum, row) => sum + (Number.parseInt(row.count, 10) || 0), 0),
    };
  }

  private expenseQuery(
    workspaceId: string,
    categoryIds: string[],
    window: { start: Date; end: Date },
  ) {
    return this.transactionRepository
      .createQueryBuilder('t')
      .where('t.workspace_id = :workspaceId', { workspaceId })
      .andWhere('t.category_id IN (:...categoryIds)', { categoryIds })
      .andWhere(spendingSideSql('t'))
      .andWhere('t.transaction_date >= :start', { start: window.start })
      .andWhere('t.transaction_date <= :end', { end: window.end })
      .andWhere('t.is_duplicate = false')
      .andWhere('t.transfer_pair_id IS NULL')
      .andWhere(flowsSql('t'));
  }

  private async getWorkspaceCurrency(workspaceId: string): Promise<string> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      select: {
        currency: true,
      },
    });
    return normalizeCurrency(workspace?.currency);
  }
}
