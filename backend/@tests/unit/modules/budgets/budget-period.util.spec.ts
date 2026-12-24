import { BudgetPeriodType } from '@/entities/budget.entity';
import {
  clampToWindow,
  computeMonthRange,
  computePeriodRange,
  normalizeLimitToMonth,
  overlapsWindow,
  parseDateOnly,
  previousPeriods,
  ROLLOVER_MAX_PERIODS,
  toMonthKey,
} from '@/modules/budgets/budget-period.util';

describe('computePeriodRange', () => {
  // A Friday, so the weekly case has to walk backwards to find its Monday.
  const friday = new Date(2026, 4, 8);

  it('starts a weekly period on Monday', () => {
    const { start, end } = computePeriodRange(BudgetPeriodType.WEEKLY, friday);
    expect(start).toEqual(new Date(2026, 4, 4));
    expect(end).toEqual(new Date(2026, 4, 10));
  });

  it('treats Sunday as the last day of the week, not the first', () => {
    const { start } = computePeriodRange(BudgetPeriodType.WEEKLY, new Date(2026, 4, 10));
    expect(start).toEqual(new Date(2026, 4, 4));
  });

  it('spans the calendar month', () => {
    const { start, end } = computePeriodRange(BudgetPeriodType.MONTHLY, friday);
    expect(start).toEqual(new Date(2026, 4, 1));
    expect(end).toEqual(new Date(2026, 4, 31));
  });

  it('spans the calendar quarter', () => {
    const { start, end } = computePeriodRange(BudgetPeriodType.QUARTERLY, friday);
    expect(start).toEqual(new Date(2026, 3, 1));
    expect(end).toEqual(new Date(2026, 5, 30));
  });

  it('spans the calendar year', () => {
    const { start, end } = computePeriodRange(BudgetPeriodType.ANNUAL, friday);
    expect(start).toEqual(new Date(2026, 0, 1));
    expect(end).toEqual(new Date(2026, 11, 31));
  });
});

describe('normalizeLimitToMonth', () => {
  it('leaves a monthly limit alone', () => {
    expect(normalizeLimitToMonth(1200, BudgetPeriodType.MONTHLY)).toBe(1200);
  });

  it('scales a weekly limit by 52/12 rather than by 4', () => {
    // 4 weeks a month would lose ~8% of the year.
    expect(normalizeLimitToMonth(120, BudgetPeriodType.WEEKLY)).toBeCloseTo(520, 6);
  });

  it('divides quarterly and annual limits down to a month', () => {
    expect(normalizeLimitToMonth(3000, BudgetPeriodType.QUARTERLY)).toBe(1000);
    expect(normalizeLimitToMonth(12000, BudgetPeriodType.ANNUAL)).toBe(1000);
  });
});

describe('month keys', () => {
  it('pads single-digit months on the way out', () => {
    expect(toMonthKey(new Date(2026, 0, 31))).toBe('2026-01');
  });

  it('spans a whole month', () => {
    const { start, end } = computeMonthRange(new Date(2026, 1, 1));
    expect(start).toEqual(new Date(2026, 1, 1));
    // 2026 is not a leap year: February must end on the 28th.
    expect(end).toEqual(new Date(2026, 1, 28));
  });
});

describe('budget windows', () => {
  const may = { start: new Date(2026, 4, 1), end: new Date(2026, 4, 31) };

  it('leaves an open-ended budget untouched', () => {
    expect(clampToWindow(may, { startsOn: null, endsOn: null })).toEqual(may);
  });

  it('does not charge a budget for the days before it started', () => {
    const clamped = clampToWindow(may, { startsOn: '2026-05-10', endsOn: null });
    expect(clamped).toEqual({ start: new Date(2026, 4, 10), end: new Date(2026, 4, 31) });
  });

  it('stops at the end of the window', () => {
    const clamped = clampToWindow(may, { startsOn: null, endsOn: '2026-05-20' });
    expect(clamped).toEqual({ start: new Date(2026, 4, 1), end: new Date(2026, 4, 20) });
  });

  it('reports no overlap once the window has closed', () => {
    const window = { startsOn: '2026-02-01', endsOn: '2026-04-30' };
    expect(clampToWindow(may, window)).toBeNull();
    expect(overlapsWindow(may, window)).toBe(false);
  });

  it('reports no overlap before the window opens', () => {
    expect(overlapsWindow(may, { startsOn: '2026-06-01', endsOn: null })).toBe(false);
  });

  it('counts a single overlapping day as an overlap', () => {
    expect(overlapsWindow(may, { startsOn: '2026-05-31', endsOn: null })).toBe(true);
  });

  // A UTC parse of '2026-05-01' lands on April 30 west of Greenwich, which
  // would put the clamp a day off against the locally built period ranges.
  it('parses a date column as local midnight', () => {
    expect(parseDateOnly('2026-05-01')).toEqual(new Date(2026, 4, 1));
  });
});

describe('previousPeriods', () => {
  const window = { startsOn: null, endsOn: null };

  it('counts the week a budget was created in on its last day, in the afternoon (#1871)', () => {
    // Created on Sunday 10 May 2026 at 15:00; the week of Monday 4 May is its first.
    const weekly = { ...window, periodType: BudgetPeriodType.WEEKLY };
    const periods = previousPeriods(weekly, new Date(2026, 4, 11), new Date(2026, 4, 10, 15), 4);

    expect(periods.map(period => period.start)).toEqual([new Date(2026, 4, 4)]);
  });

  it('stops at year 100 instead of wrapping to 1999 and walking forever', () => {
    // `new Date(99, 0, 1)` is 1999: the walk past year 100 used to jump forward.
    const annual = { ...window, periodType: BudgetPeriodType.ANNUAL };
    const periods = previousPeriods(annual, new Date(2026, 0, 1), new Date(100, 0, 1), ROLLOVER_MAX_PERIODS);

    expect(periods).toHaveLength(2026 - 100);
    expect(periods[0].start.getFullYear()).toBe(100);
    expect(periods.at(-1)?.start).toEqual(new Date(2025, 0, 1));
  });

  it('stops a weekly walk whose day before wraps from year 99 to 1999', () => {
    // A Monday in year 99 is the start of the week 0100-01-01 falls in; the day before it wraps.
    const near = new Date(2000, 5, 15);
    near.setFullYear(102);
    const weekly = { startsOn: '0100-01-01', endsOn: null, periodType: BudgetPeriodType.WEEKLY };
    const currentStart = computePeriodRange(BudgetPeriodType.WEEKLY, near).start;
    const periods = previousPeriods(weekly, currentStart, parseDateOnly('0100-01-01'), 20_000);

    expect(periods.length).toBeLessThan(200);
    expect(periods.every(period => period.start.getFullYear() <= 102)).toBe(true);
    const starts = periods.map(period => period.start.getTime());
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });

  it('walks back at most ROLLOVER_MAX_PERIODS, oldest first', () => {
    const weekly = { ...window, periodType: BudgetPeriodType.WEEKLY };
    const periods = previousPeriods(weekly, new Date(2026, 4, 4), new Date(1900, 0, 1), ROLLOVER_MAX_PERIODS);

    expect(periods).toHaveLength(ROLLOVER_MAX_PERIODS);
    expect(periods.at(-1)?.start).toEqual(new Date(2026, 3, 27));
    expect(periods[0].start).toEqual(new Date(2026, 3, 27 - 7 * (ROLLOVER_MAX_PERIODS - 1)));
  });
});
