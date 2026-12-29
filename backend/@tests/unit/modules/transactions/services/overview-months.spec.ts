import { describe, expect, it } from 'vitest';
import { periodBounds } from '../../../../../src/contracts/workspaces/pay-period';
import {
  countByMonth,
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
  const today = '2026-12-20';
  const twelve = [
    '2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07',
    '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01',
  ];
  const keys = (open: string | null, context = startingOn(1)) =>
    overviewMonths(context, today, open).months.map(card => card.month);

  it('lists the twelve months up to this month whichever of them is open', () => {
    for (const open of ['2026-12', '2026-11', '2026-01', null]) {
      const { months, ranges } = overviewMonths(undefined, today, open);
      expect(months.map(card => card.month)).toEqual(twelve);
      expect(months[0]).toEqual({ month: '2026-12', first: '2026-12-01', last: '2026-12-31' });
      expect(ranges).toEqual([{ first: '2026-01-01', last: '2026-12-31' }]);
    }
  });

  it("starts at the workspace month today falls in, and keeps it when an older one is open", () => {
    // Months start on the 16th: 20 December is in January's period.
    const sixteenth = startingOn(16);
    const listed = ['2027-01', ...twelve.slice(0, 11)];
    for (const open of ['2027-01', '2026-11', '2026-02', null]) {
      expect(keys(open, sixteenth)).toEqual(listed);
    }
    expect(keys('2025-10', sixteenth)).toEqual([...listed, '2025-10']);
    const { months, ranges } = overviewMonths(sixteenth, today, '2026-11');
    expect(months[0]).toEqual({ month: '2027-01', first: '2026-12-16', last: '2027-01-15' });
    expect(ranges).toEqual([{ first: '2026-01-16', last: '2027-01-15' }]);
    // Months start on the 10th: 5 January is still December's.
    expect(overviewMonths(startingOn(10), '2027-01-05', null).months[0].month).toBe('2026-12');
  });

  it('lists the current period on top when months start on the 20th (#1740)', () => {
    // 23 December 2026 falls in 20 Dec – 19 Jan, named January 2027; months from the 1st keep December.
    const { months } = overviewMonths(startingOn(20), '2026-12-23', null);
    expect(months[0]).toEqual({ month: '2027-01', first: '2026-12-20', last: '2027-01-19' });
    expect(months[1]).toEqual({ month: '2026-12', first: '2026-11-20', last: '2026-12-19' });
    expect(overviewMonths(startingOn(1), '2026-12-23', null).months[0]).toEqual({
      month: '2026-12',
      first: '2026-12-01',
      last: '2026-12-31',
    });
  });

  it('gives an older open month one card at the bottom, the twelve unmoved', () => {
    const { months, ranges } = overviewMonths(undefined, today, '2019-03');
    expect(months.map(card => card.month)).toEqual([...twelve, '2019-03']);
    expect(ranges[1]).toEqual({ first: '2019-03-01', last: '2019-03-31' });
    expect(overviewMonths(startingOn(16), today, '2019-03').ranges[1]).toEqual({
      first: '2019-02-16',
      last: '2019-03-15',
    });
  });

  it('gives a later open month one card on top', () => {
    const { months, ranges } = overviewMonths(undefined, today, '2027-02');
    expect(months.map(card => card.month)).toEqual(['2027-02', ...twelve]);
    expect(ranges[1]).toEqual({ first: '2027-02-01', last: '2027-02-28' });
  });

  it('stays bounded at the ends of the calendar', () => {
    for (const context of [startingOn(1), startingOn(16)]) {
      expect(overviewMonths(context, today, '0050-01').months.at(-1)).toEqual({
        month: '0050-01',
        first: '0050-01-01',
        last: '0050-01-31',
      });
      const far = overviewMonths(context, today, '9999-12');
      expect(far.months).toHaveLength(13);
      expect(far.ranges[1]).toEqual({ first: '9999-12-01', last: '9999-12-31' });
    }
  });

  it('knows February of a leap year', () => {
    expect(overviewMonths(undefined, today, '2024-02').ranges[1].last).toBe('2024-02-29');
  });
});

describe('countByMonth', () => {
  const days = [
    { day: '2026-11-20', count: 2 },
    { day: '2026-12-15', count: 1 },
    { day: '2026-12-16', count: 4 },
    { day: '2027-01-15', count: 3 },
  ];

  it("counts each card's own days, so a card counts what a click on it lists", () => {
    const { months } = overviewMonths(startingOn(16), '2026-12-20', null);
    const counts = countByMonth(months, days);
    expect(counts.slice(0, 2)).toEqual([
      { month: '2027-01', count: 7 },
      { month: '2026-12', count: 3 },
    ]);
    expect(counts.reduce((sum, row) => sum + row.count, 0)).toBe(10);
  });

  it('counts calendar months without a setting', () => {
    const { months } = overviewMonths(undefined, '2026-12-20', null);
    expect(countByMonth(months, days).slice(0, 2)).toEqual([
      { month: '2026-12', count: 5 },
      { month: '2026-11', count: 2 },
    ]);
  });
});
