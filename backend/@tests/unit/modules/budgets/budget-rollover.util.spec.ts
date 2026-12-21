import { BudgetRolloverMode } from '@/entities/budget.entity';
import { limitAt, limitHistoryAfter, pastPeriods } from '@/modules/budgets/budget-limit-history';
import { percentOf, resolveAvailable } from '@/modules/budgets/budget-rollover.util';

/** Past periods that all had a limit of 100. */
const at100 = (spent: number[]) => spent.map(value => ({ spent: value, limit: 100 }));

describe('resolveAvailable', () => {
  it('starts every period at the limit without rollover', () => {
    expect(resolveAvailable(100, BudgetRolloverMode.NONE, at100([20, 150]))).toEqual({
      carriedAmount: 0,
      availableAmount: 100,
    });
    expect(resolveAvailable(100, undefined, at100([20]))).toEqual({ carriedAmount: 0, availableAmount: 100 });
  });

  it('carries leftover and overspend whole into the next period', () => {
    // 100 − 30 = 70 left, then 170 − 200 = −30 overspent → 70 available now.
    expect(resolveAvailable(100, BudgetRolloverMode.CARRY, at100([30, 200]))).toEqual({
      carriedAmount: -30,
      availableAmount: 70,
    });
    expect(resolveAvailable(100, BudgetRolloverMode.CARRY, at100([0, 0]))).toEqual({
      carriedAmount: 200,
      availableAmount: 300,
    });
  });

  it('refills up to the limit and never above it, but still deducts overspend', () => {
    expect(resolveAvailable(100, BudgetRolloverMode.REFILL, at100([0, 0]))).toEqual({
      carriedAmount: 0,
      availableAmount: 100,
    });
    expect(resolveAvailable(100, BudgetRolloverMode.REFILL, at100([130]))).toEqual({
      carriedAmount: -30,
      availableAmount: 70,
    });
    // A dent is repaired by the next untouched period.
    expect(resolveAvailable(100, BudgetRolloverMode.REFILL, at100([130, 0]))).toEqual({
      carriedAmount: 0,
      availableAmount: 100,
    });
  });
});

describe('percentOf', () => {
  it('can pass 100 and reads 100 when nothing is available but something was spent', () => {
    expect(percentOf(150, 100)).toBe(150);
    expect(percentOf(10, 0)).toBe(100);
    expect(percentOf(0, 0)).toBe(0);
    expect(percentOf(0, -20)).toBe(0);
  });
});

describe('a rollover budget whose limit changed', () => {
  // Six past months, each spent exactly to its limit.
  const months = (limit: number) => Array.from({ length: 6 }, () => ({ spent: limit, limit }));

  it('has the new limit available after a raise, not six months of the difference', () => {
    expect(resolveAvailable(200, BudgetRolloverMode.CARRY, months(100))).toEqual({
      carriedAmount: 0,
      availableAmount: 200,
    });
  });

  it('has the new limit available after a cut, not six months in the red', () => {
    for (const mode of [BudgetRolloverMode.CARRY, BudgetRolloverMode.REFILL]) {
      expect(resolveAvailable(100, mode, months(200))).toEqual({ carriedAmount: 0, availableAmount: 100 });
    }
  });
});

describe('limit history', () => {
  const budget = {
    limitAmount: 300,
    limitHistory: [
      { until: '2026-09-15', amount: 200 },
      { until: '2026-06-01', amount: 100 },
    ],
  };

  it('gives a period the limit it ended under', () => {
    expect(limitAt(budget, new Date(2026, 4, 31))).toBe(100);
    expect(limitAt(budget, new Date(2026, 5, 30))).toBe(200);
    expect(limitAt(budget, new Date(2026, 8, 14))).toBe(200);
    expect(limitAt(budget, new Date(2026, 8, 30))).toBe(300);
  });

  it('gives a period ending on the day of a change the new limit', () => {
    // Changed on 2026-06-01: May (ended 31 May) had 100; a period ending on 1 June already has 200.
    expect(limitAt(budget, new Date(2026, 5, 1))).toBe(200);
  });

  it('reads a malformed history as none', () => {
    expect(limitAt({ limitAmount: 150, limitHistory: {} as never }, new Date(2020, 0, 31))).toBe(150);
  });

  it('counts at the current limit with no history', () => {
    expect(limitAt({ limitAmount: 150, limitHistory: [] }, new Date(2020, 0, 31))).toBe(150);
  });

  it('records the old limit up to the day it changed, and nothing when it stays', () => {
    const today = new Date(2026, 10, 23);

    expect(limitHistoryAfter({ limitAmount: 100, limitHistory: [], currency: 'USD' }, { limitAmount: 200 }, today)).toEqual({
      limitHistory: [{ until: '2026-11-23', amount: 100 }],
    });
    expect(limitHistoryAfter({ limitAmount: 100, limitHistory: [], currency: 'USD' }, { limitAmount: '100.00' }, today)).toEqual({});
    expect(limitHistoryAfter({ limitAmount: 100, limitHistory: [], currency: 'USD' }, {}, today)).toEqual({});
  });

  it('starts the history over in a new currency: old limits are amounts in the old one', () => {
    const usd = { limitAmount: 100, limitHistory: [{ until: '2026-06-01', amount: 80 }], currency: 'USD' };

    expect(limitHistoryAfter(usd, { limitAmount: 15000, currency: 'JPY' })).toEqual({ limitHistory: [], periodMoves: [] });
    expect(limitHistoryAfter(usd, { currency: 'JPY' })).toEqual({ limitHistory: [], periodMoves: [] });
    expect(limitHistoryAfter(usd, { limitAmount: 120, currency: 'usd' }, new Date(2026, 10, 23))).toEqual({
      limitHistory: [
        { until: '2026-06-01', amount: 80 },
        { until: '2026-11-23', amount: 100 },
      ],
    });
  });
});

describe('pastPeriods', () => {
  const budget = { limitAmount: 100, limitHistory: [] };
  const week = (day: number) => ({ start: new Date(2026, 0, day), end: new Date(2026, 0, day + 6) });

  it('deals unsorted rows into their periods in one pass, skipping gaps and unconverted rows', () => {
    // 5–11 Jan, then a gap the window skips, then 19–25 Jan.
    const periods = [week(5), week(19)];
    const rows = [
      { date: '2026-01-20', value: 15 },
      { date: '2026-01-06', value: 10 },
      { date: '2026-01-14', value: 999 },
      { date: '2026-01-11', value: 5 },
      { date: '2026-01-07', value: null },
      { date: '2026-01-25', value: -40 },
      { date: '2026-01-02', value: 7 },
    ];

    expect(pastPeriods(budget, periods, rows)).toEqual([
      // The row with no rate (7 Jan) marks its period unrated; the sum is only what had a rate.
      { limit: 100, spent: 15, end: new Date(2026, 0, 11), unrated: true },
      // Refunds outweigh the spending: nothing below zero.
      { limit: 100, spent: 0, end: new Date(2026, 0, 25), unrated: false },
    ]);
  });
});

describe('resolveAvailable with a settled period that had an unrated row', () => {
  it('leaves the carry and the available amount unknown, but not without rollover', () => {
    const unrated = [{ limit: 100, spent: 30, unrated: true }];
    expect(resolveAvailable(100, BudgetRolloverMode.CARRY, unrated)).toEqual({
      carriedAmount: null,
      availableAmount: null,
    });
    expect(resolveAvailable(100, BudgetRolloverMode.NONE, unrated)).toEqual({
      carriedAmount: 0,
      availableAmount: 100,
    });
    expect(percentOf(null, 100)).toBeNull();
  });
});
