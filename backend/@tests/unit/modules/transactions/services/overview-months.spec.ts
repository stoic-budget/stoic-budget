import { describe, expect, it } from 'vitest';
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
      expect(overviewMonths(thisMonth, open).months).toEqual(twelve);
    }
  });

  it('bounds the count query half-open from the oldest month to after the newest', () => {
    expect(overviewMonths(thisMonth, {})).toMatchObject({ first: '2026-01-01', before: '2027-01-01' });
  });

  it('stretches down to an older open month without moving the newer ones', () => {
    const { months, first } = overviewMonths(thisMonth, period('2025-10-01', '2025-10-31'));
    expect(months.slice(0, 12)).toEqual(twelve);
    expect(months.slice(12)).toEqual(['2025-12', '2025-11', '2025-10']);
    expect(first).toBe('2025-10-01');
  });

  it('stretches up to a month after this one', () => {
    const { months, before } = overviewMonths(thisMonth, period('2027-02-01', '2027-02-28'));
    expect(months.slice(0, 3)).toEqual(['2027-02', '2027-01', '2026-12']);
    expect(months).toHaveLength(14);
    expect(before).toBe('2027-03-01');
  });

  it('covers both months a pay period spans', () => {
    const { months } = overviewMonths(thisMonth, period('2025-11-25', '2025-12-24'));
    expect(months.slice(-2)).toEqual(['2025-12', '2025-11']);
  });
});
