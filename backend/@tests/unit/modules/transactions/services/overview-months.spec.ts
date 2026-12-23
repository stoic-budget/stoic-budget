import { describe, expect, it } from 'vitest';
import { periodBounds } from '../../../../../src/contracts/workspaces/pay-period';
import { overviewMonths } from '../../../../../src/modules/transactions/services/overview-months';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const period = (from: string, to: string) => ({ dateFrom: day(from), dateTo: day(to) });

describe('overviewMonths', () => {
  const thisMonth = '2026-12';
  const twelve = [
    '2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07',
    '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01',
  ];

  it('lists the twelve months up to this month whichever of them is open', () => {
    for (const open of [period('2026-12-01', '2026-12-31'), period('2026-11-01', '2026-11-30'), {}]) {
      expect(overviewMonths(thisMonth, open)).toEqual({
        months: twelve,
        ranges: [{ first: '2026-01-01', last: '2026-12-31' }],
      });
    }
  });

  it('keeps the same twelve cards for every month of a month that starts on the 10th or the 25th', () => {
    for (const start of [10, 25]) {
      const context = { monthStart: { kind: 'day' as const, day: start } };
      for (const open of ['2026-12', '2026-11', '2026-01']) {
        const { from, to } = periodBounds(context, open);
        expect(overviewMonths(thisMonth, period(from, to)).months).toEqual(twelve);
      }
    }
  });

  it('gives an older open month one card at the bottom, the twelve unmoved', () => {
    const { months, ranges } = overviewMonths(thisMonth, period('2019-03-01', '2019-03-31'));
    expect(months).toEqual([...twelve, '2019-03']);
    expect(ranges[1]).toEqual({ first: '2019-03-01', last: '2019-03-31' });
  });

  it('gives a later open month one card on top', () => {
    const { months, ranges } = overviewMonths(thisMonth, period('2027-02-01', '2027-02-28'));
    expect(months).toEqual(['2027-02', ...twelve]);
    expect(ranges[1]).toEqual({ first: '2027-02-01', last: '2027-02-28' });
  });

  it('stays bounded at the ends of the calendar', () => {
    expect(overviewMonths(thisMonth, period('0050-01-01', '0050-01-31')).months.at(-1)).toBe('0050-01');
    const far = overviewMonths(thisMonth, period('9999-12-01', '9999-12-31'));
    expect(far.months).toHaveLength(13);
    expect(far.ranges[1]).toEqual({ first: '9999-12-01', last: '9999-12-31' });
  });

  it('knows February of a leap year', () => {
    expect(overviewMonths(thisMonth, period('2024-02-01', '2024-02-29')).ranges[1].last).toBe('2024-02-29');
  });
});
