import { noteLeftOutRate } from '../../common/utils/currency.util';
import { roundToScale } from '../../common/utils/money.util';
import type { DashboardCashFlowPoint, DashboardMonthlyCashFlowPoint } from '../../contracts';
import type { WithinLimitAmount } from '../budgets/budget-within-limit.util';
import {
  convertRows,
  type DayConvert,
  type DayRow,
  wasLeftOut,
} from '../exchange-rates/day-converter';

/** Two parts of one figure; unknown when either is. */
export const addKnown = (left: number | null, right: number | null): number | null =>
  left === null || right === null ? null : left + right;

const rounded = (value: number | null, currency?: string) =>
  value === null ? null : roundToScale(value, currency);

/**
 * Income and expense per bucket in `target`, each row converted at its day's rate and rounded on
 * its own. A row without a rate makes its side of its bucket null, never a smaller sum.
 */
export function bucketCashFlow(
  rows: Array<DayRow<'date' | 'income' | 'expense' | 'count'>>,
  convert: DayConvert,
  target: string,
): Map<string, DashboardCashFlowPoint> {
  const points = new Map<string, DashboardCashFlowPoint>();
  for (const row of rows) {
    const point = points.get(row.date) ?? { date: row.date, income: 0, expense: 0, budgeted: 0 };
    const side = (amount: string) => {
      const part = { count: row.count, currency: row.currency, day: row.day, amount };
      const converted = convertRows(convert, part, target);
      return wasLeftOut(convert, { amount, currency: row.currency }, converted) ? null : converted;
    };
    points.set(row.date, {
      ...point,
      income: addKnown(point.income, side(row.income)),
      expense: addKnown(point.expense, side(row.expense)),
    });
  }
  for (const [date, point] of points) {
    const income = rounded(point.income, target);
    const expense = rounded(point.expense, target);
    points.set(date, { ...point, income, expense, budgeted: expense === null ? null : 0 });
  }
  return points;
}

/**
 * Adds each row's within-limit part to its day, never above the day's spending. A part nobody
 * can tell (no rate, to the budget's currency or the answer's) leaves the day's figure unknown.
 */
export function addWithinLimit(
  points: Map<string, DashboardCashFlowPoint>,
  rows: WithinLimitAmount[],
  convert: DayConvert,
  target: string,
): void {
  for (const row of rows) {
    const point = points.get(row.date);
    // Null already: the day's spending itself is unknown.
    if (!point || point.expense === null || point.budgeted === null) continue;
    const amount = row.amount === null ? null : convert(row.amount, row.currency, row.date);
    const left =
      amount === null || wasLeftOut(convert, { ...row, amount: row.amount as number }, amount);
    if (left) {
      row.missing?.filter(code => code !== target).forEach(noteLeftOutRate);
    }
    point.budgeted = left ? null : Math.min(point.expense, point.budgeted + (amount as number));
  }
}

const net = (income: number | null, expense: number | null) =>
  income === null || expense === null ? null : roundToScale(income - expense);

/** The months of a monthly answer and what they add up to; an unknown month leaves its totals unknown. */
export function monthlyFlow(sums: Map<string, DashboardCashFlowPoint>, months: string[]) {
  const points: DashboardMonthlyCashFlowPoint[] = months.map(month => {
    const sum = sums.get(month) ?? { income: 0, expense: 0 };
    const income = rounded(sum.income);
    const expense = rounded(sum.expense);
    return { month, income, expense, net: net(income, expense) };
  });
  const income = rounded(points.reduce<number | null>((sum, p) => addKnown(sum, p.income), 0));
  const expense = rounded(points.reduce<number | null>((sum, p) => addKnown(sum, p.expense), 0));
  return { points, totals: { income, expense, net: net(income, expense) } };
}

/**
 * Buckets as plain numbers, for the trends: their answer is withheld whole when any row was left
 * out (`trendResponse`), so a 0 standing in for an unknown side is never read.
 */
export const withheldBuckets = (points: Map<string, DashboardCashFlowPoint>) =>
  new Map(
    [...points].map(([date, point]) => [
      date,
      {
        date: point.date,
        income: point.income ?? 0,
        expense: point.expense ?? 0,
        budgeted: point.budgeted ?? 0,
      },
    ]),
  );
