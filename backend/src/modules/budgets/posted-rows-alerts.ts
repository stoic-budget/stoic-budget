import { In, type Repository } from 'typeorm';
import { type Budget, BudgetRolloverMode } from '../../entities/budget.entity';
import type { Category } from '../../entities/category.entity';
import type { Transaction } from '../../entities/transaction.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import type { PayPeriodService } from '../pay-period/pay-period.service';
import { categoryFamily } from '../reports/budget-variance.util';
import {
  alertCurrentPeriod,
  alertPastPeriods,
  type BudgetAlertDeps,
  type MeasuredPeriod,
} from './budget-alerts';
import { type HistoryRequest, measurePeriods, type PeriodFigure } from './budget-history';
import {
  clampToWindow,
  computePeriodRange,
  localDay,
  parseDateOnly,
  previousPeriods,
  ROLLOVER_MAX_PERIODS,
} from './budget-period.util';

export interface PostedRowsDeps extends BudgetAlertDeps {
  transactions: Repository<Transaction>;
  categories?: Repository<Category>;
  exchangeRates?: ExchangeRatesService;
  payPeriods?: PayPeriodService;
}

type Range = { start: Date; end: Date };
const dayAfter = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);

/**
 * Alerts for rows that start counting (#663), for every budget covering them:
 * the current period's as always, and each closed period a row is dated in.
 * Built to scale to a two-year backfill: the rows, categories and budgets are
 * read once, and every budget's periods are measured together (one spending
 * query, one rate curve per currency) rather than period by period.
 */
export async function alertForPostedRows(
  deps: PostedRowsDeps,
  workspaceId: string,
  transactionIds: string[],
  now = new Date(),
): Promise<void> {
  if (transactionIds.length === 0) return;
  const rows = await deps.transactions.find({
    where: { workspaceId, id: In(transactionIds) },
    select: { id: true, transactionDate: true, categoryId: true },
  });
  const dated = rows.filter(row => row.categoryId);
  if (dated.length === 0) return;
  const [budgets, categories, payPeriod] = await Promise.all([
    deps.budgets.find({ where: { workspaceId }, relations: { category: true } }),
    deps.categories?.find({ where: { workspaceId }, select: { id: true, parentId: true } }) ?? [],
    deps.payPeriods?.contextFor(workspaceId),
  ]);
  const parentOf = new Map(categories.map(category => [category.id, category.parentId ?? null]));
  const range = (budget: Budget, at: Date): Range =>
    computePeriodRange(budget.periodType, at, payPeriod);

  const plans: Array<{ budget: Budget; current: Range; past: Map<string, Range> }> = [];
  const requests: HistoryRequest[] = [];
  for (const budget of budgets) {
    const family = categoryFamily(budget.categoryId, parentOf);
    const days = dated
      .filter(row => family.has(row.categoryId as string))
      .map(row => parseDateOnly(row.transactionDate));
    if (days.length === 0) continue;
    const current = range(budget, now);
    const past = new Map<string, Range>();
    for (const day of days) {
      const period = range(budget, day);
      // Nobody planned against a budget that did not exist yet.
      const existed = !budget.createdAt || dayAfter(period.end) > new Date(budget.createdAt);
      if (period.end < current.start && existed && clampToWindow(period, budget)) {
        past.set(localDay(period.start), period);
      }
    }
    // A rollover budget's money walks the carry from its start; others need only the periods asked.
    const earliest = [...past.values()].reduce(
      (min, p) => (p.start < min ? p.start : min),
      current.start,
    );
    const began =
      budget.rolloverMode && budget.rolloverMode !== BudgetRolloverMode.NONE
        ? budget.startsOn
          ? parseDateOnly(budget.startsOn)
          : budget.createdAt
            ? new Date(budget.createdAt)
            : earliest
        : earliest;
    const periods = previousPeriods(
      budget,
      dayAfter(current.end),
      began < earliest ? began : earliest,
      ROLLOVER_MAX_PERIODS,
      payPeriod,
    );
    requests.push({ budget, family: [...family], periods });
    plans.push({ budget, current, past });
  }
  const figures = await measurePeriods(deps, workspaceId, requests);

  for (const { budget, current, past } of plans) {
    const byStart = new Map<string, PeriodFigure>();
    for (const figure of figures.get(budget.id) ?? []) {
      byStart.set(localDay(range(budget, figure.start).start), figure);
    }
    const measured = (figure: PeriodFigure) => ({
      spentAmount: figure.spent,
      percentUsed: figure.percentUsed,
      availableAmount: figure.available,
      carriedAmount: figure.available === null ? null : figure.available - figure.limit,
    });
    const currentFigure = byStart.get(localDay(current.start));
    if (currentFigure) await alertCurrentPeriod(deps, budget, measured(currentFigure), current);
    const over: MeasuredPeriod[] = [];
    for (const [start, period] of past) {
      const figure = byStart.get(start);
      if (figure) over.push({ period, measured: measured(figure) });
    }
    await alertPastPeriods(deps, budget, over);
  }
}
