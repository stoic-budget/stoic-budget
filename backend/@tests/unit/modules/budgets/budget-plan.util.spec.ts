import { describe, expect, it, vi } from 'vitest';
import type { PayPeriodContext } from '../../../../src/contracts';
import { BudgetPeriodType } from '../../../../src/entities/budget.entity';
import * as limits from '../../../../src/modules/budgets/budget-limit-history';
import { computePeriodRange, localDay } from '../../../../src/modules/budgets/budget-period.util';
import { plannedParts, plannedTotal } from '../../../../src/modules/budgets/budget-plan.util';
import { daysIn, dayNumber } from '../../../../src/modules/budgets/left-to-spend.util';

vi.mock('../../../../src/modules/budgets/budget-limit-history', async original => {
  const actual = await original<typeof import('../../../../src/modules/budgets/budget-limit-history')>();
  return { ...actual, limitAt: vi.fn(actual.limitAt) };
});

type Planned = Parameters<typeof plannedTotal>[0];

const budget = (periodType: BudgetPeriodType, extra: Partial<Planned> = {}): Planned => ({
  periodType,
  limitAmount: 70,
  limitHistory: [],
  periodMoves: [],
  startsOn: null,
  endsOn: null,
  ...extra,
});

/** The plan walked one period at a time, as `plannedParts` gives it. */
const stepByStep = (b: Planned, span: { from: string; to: string }, payPeriod?: PayPeriodContext) =>
  plannedParts(b, span, payPeriod).reduce(
    (sum, { part, limit, governedDays }) => sum + (limit * daysIn(part)) / governedDays,
    0,
  );

const types = [
  BudgetPeriodType.WEEKLY,
  BudgetPeriodType.MONTHLY,
  BudgetPeriodType.QUARTERLY,
  BudgetPeriodType.ANNUAL,
];
const months: Array<PayPeriodContext | undefined> = [
  undefined,
  { monthStart: { kind: 'day', day: 25 } },
  { monthStart: { kind: 'last_business_day' }, holidays: [] },
  // A month from the 15th is named after the month it starts in.
  { monthStart: { kind: 'day', day: 15 } },
  // Salary on the 3rd, booked early for March 2026 and September 2031: those months start on 27 February and 30 August.
  { monthStart: { kind: 'salary' }, salary: { dayOfMonth: 3, paydays: ['2031-08-30', '2026-02-27'] } },
];

describe('plannedTotal', () => {
  it('adds up to what the plan walked one period at a time gives', () => {
    for (const type of types) {
      for (const payPeriod of months) {
        // A cover on the period around 10 March 2026, and one around 3 August 2027.
        const endOf = (day: string) => localDay(computePeriodRange(type, new Date(day), payPeriod).end);
        const budgets = [
          budget(type),
          budget(type, { startsOn: '2025-11-20', endsOn: '2027-05-09' }),
          budget(type, {
            limitHistory: [
              { until: '2026-02-14', amount: 40 },
              { until: '2026-09-30', amount: 55 },
            ],
            periodMoves: [
              { id: 'a', end: endOf('2026-03-10T12:00:00'), amount: 25, peerId: 'p' },
              { id: 'b', end: endOf('2027-08-03T12:00:00'), amount: -15, peerId: 'p' },
            ],
          }),
          budget(type, {
            startsOn: '2026-01-17',
            limitHistory: [{ until: '2026-06-02', amount: 90 }],
            periodMoves: [{ id: 'c', end: endOf('2026-01-20T12:00:00'), amount: 10, peerId: 'p' }],
          }),
        ];
        const windows = [
          { from: '2026-01-01', to: '2026-12-31' },
          { from: '2025-06-13', to: '2028-02-29' },
          { from: '2026-03-05', to: '2026-03-05' },
          { from: '2024-01-01', to: '2031-10-17' },
          // The last workspace month with a name ends in December 9999.
          { from: '9990-01-01', to: '9999-12-31' },
        ];
        for (const b of budgets) {
          for (const window of windows) {
            expect(Number.isFinite(plannedTotal(b, window, payPeriod))).toBe(true);
            expect(plannedTotal(b, window, payPeriod)).toBeCloseTo(stepByStep(b, window, payPeriod), 6);
          }
        }
      }
    }
  });

  it('stops at the last workspace month with a name when the next runs into year 10000', () => {
    const monthly = budget(BudgetPeriodType.MONTHLY);
    const fromThe15th = months[3];
    // 14 days of the month from 15 December 9998, the eleven months from 15 January to
    // 14 December 9999, and nothing after: the month from 15 December 9999 has no end.
    const expected = (70 * 14) / 31 + 11 * 70;
    expect(plannedTotal(monthly, { from: '9999-01-01', to: '9999-12-31' }, fromThe15th)).toBeCloseTo(expected, 6);
    expect(stepByStep(monthly, { from: '9999-01-01', to: '9999-12-31' }, fromThe15th)).toBeCloseTo(expected, 6);
    expect(Number.isFinite(plannedTotal(monthly, { from: '2026-01-01', to: '9999-12-31' }, months[4]))).toBe(true);
  });

  it('takes a few steps for a window to the last day of year 9999, and the right figure', () => {
    const window = { from: '1900-01-01', to: '9999-12-31' };
    const counted = vi.mocked(limits.limitAt);
    counted.mockClear();

    // 70 a week with no start or end: 10 a day, every day of the window.
    expect(plannedTotal(budget(BudgetPeriodType.WEEKLY), window)).toBeCloseTo(10 * daysIn(window), 4);
    const changed = budget(BudgetPeriodType.WEEKLY, {
      limitHistory: [{ until: '2026-06-01', amount: 35 }],
    });
    // 5 a day through the week the old limit ended in (Monday 1 June 2026 starts the next), then 10.
    const switchDay = dayNumber('2026-06-01');
    const expected = 5 * (switchDay - dayNumber(window.from)) + 10 * (dayNumber(window.to) - switchDay + 1);
    expect(plannedTotal(changed, window)).toBeCloseTo(expected, 4);
    // A month from the 25th: each day's share is its own, so two halves add up to the whole.
    const monthly = budget(BudgetPeriodType.MONTHLY);
    expect(plannedTotal(monthly, window, months[1])).toBeCloseTo(
      plannedTotal(monthly, { from: window.from, to: '5000-03-14' }, months[1]) +
        plannedTotal(monthly, { from: '5000-03-15', to: window.to }, months[1]),
      4,
    );
    // About 422,000 weeks, walked one at a time, would ask for as many limits.
    expect(counted.mock.calls.length).toBeLessThan(50);
  });
});
