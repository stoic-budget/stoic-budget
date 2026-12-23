import { describe, expect, it } from 'vitest';
import { periodBounds } from '../../../../../src/contracts/workspaces/pay-period';
import {
  openMonth,
  overviewMonths,
} from '../../../../../src/modules/transactions/services/overview-months';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const startingOn = (start: number) => ({ monthStart: { kind: 'day' as const, day: start } });

describe('openMonth', () => {
  it('names the open period the way the workspace names its months', () => {
    for (const start of [1, 10, 16, 25]) {
      for (const month of ['2026-12', '2026-11', '2026-01', '2025-10']) {
        const { from, to } = periodBounds(startingOn(start), month);
        expect(openMonth(startingOn(start), { dateFrom: day(from), dateTo: day(to) })).toBe(month);
      }
    }
  });

  it('reads calendar months without a setting, and nothing without a period', () => {
    expect(openMonth(undefined, { dateFrom: day('2026-11-01'), dateTo: day('2026-11-30') })).toBe(
      '2026-11',
    );
    expect(openMonth(undefined, {})).toBeNull();
  });

  it('names a month at either end of the calendar by its own key', () => {
    for (const start of [1, 16]) {
      expect(openMonth(startingOn(start), { dateFrom: day('0050-01-01') })).toBe('0050-01');
      expect(openMonth(startingOn(start), { dateFrom: day('9999-12-31') })).toBe('9999-12');
    }
  });
});

describe('overviewMonths', () => {
  const thisMonth = '2026-12';
  const twelve = [
    '2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07',
    '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01',
  ];

  it('lists the twelve months up to this month whichever of them is open', () => {
    for (const open of ['2026-12', '2026-11', '2026-01', null]) {
      expect(overviewMonths(thisMonth, open)).toEqual({
        months: twelve,
        ranges: [{ first: '2026-01-01', last: '2026-12-31' }],
      });
    }
  });

  it('gives an older open month one card at the bottom, the twelve unmoved', () => {
    const { months, ranges } = overviewMonths(thisMonth, '2019-03');
    expect(months).toEqual([...twelve, '2019-03']);
    expect(ranges[1]).toEqual({ first: '2019-03-01', last: '2019-03-31' });
  });

  it('gives a later open month one card on top', () => {
    const { months, ranges } = overviewMonths(thisMonth, '2027-02');
    expect(months).toEqual(['2027-02', ...twelve]);
    expect(ranges[1]).toEqual({ first: '2027-02-01', last: '2027-02-28' });
  });

  it('stays bounded at the ends of the calendar', () => {
    expect(overviewMonths(thisMonth, '0050-01').months.at(-1)).toBe('0050-01');
    const far = overviewMonths(thisMonth, '9999-12');
    expect(far.months).toHaveLength(13);
    expect(far.ranges[1]).toEqual({ first: '9999-12-01', last: '9999-12-31' });
  });

  it('knows February of a leap year', () => {
    expect(overviewMonths(thisMonth, '2024-02').ranges[1].last).toBe('2024-02-29');
  });
});
