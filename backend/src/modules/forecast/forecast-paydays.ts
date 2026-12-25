import {
  type ForecastEvent,
  formatDateOnly,
  type IncomeRow,
  projectIncome,
  type RecurringIncome,
} from './forecast.engine';
import { incomeStreams, streamKey } from './income-streams';
import { projectPaydays, scheduleOf } from './paycheck-schedule';

/**
 * The paydays of the detected payers as inflow events. A payer twice a month
 * on two fixed days (the 1st and the 15th) keeps both days, as the paycheck
 * planner reads it (`scheduleOf`): a step of 14 or 15 days would drift off them
 * and add a payday or two a year. Every other payer is projected by the engine.
 */
export function paydayEvents(
  recurring: Array<RecurringIncome & { sourceId: string }>,
  rows: IncomeRow[],
  today: string,
  horizonEnd: string,
): ForecastEvent[] {
  const streams = incomeStreams(rows);
  return recurring.flatMap(income => {
    const paydays = (streams.get(streamKey({ ...income, counterpartyName: income.label })) ?? [])
      .map(row => dateOnly(row.transactionDate))
      .sort();
    const schedule = scheduleOf(income, paydays);
    if (schedule.cadence !== 'semimonthly') {
      return projectIncome(income, income.sourceId, today, horizonEnd);
    }
    return projectPaydays(schedule, income.lastDate, today, horizonEnd).map(payday => ({
      date: payday.date,
      label: income.label,
      amount: income.amount,
      kind: 'income' as const,
      sourceId: income.sourceId,
      ...(payday.isLate ? { isOverdue: true } : {}),
    }));
  });
}

const dateOnly = (value: string | Date): string =>
  value instanceof Date ? formatDateOnly(value) : value.slice(0, 10);
