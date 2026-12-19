import { describe, expect, it } from 'vitest';
import type { CategorySummary } from '@/app/lib/contracts';
import { monthRange, usualSpending } from './usual-spending';

const summary = (
  months: Array<[string, number | null]>,
  averagePerMonth: number | null,
): CategorySummary =>
  ({
    currency: 'EUR',
    months: months.map(([month, amount]) => ({ month, amount })),
    averagePerMonth,
  }) as CategorySummary;

describe('usualSpending', () => {
  it('names the months the average is made of, without the running one or the empty ones', () => {
    const usual = usualSpending(
      summary(
        [
          ['2026-08', 0],
          ['2026-09', 200],
          ['2026-10', 0],
          ['2026-11', 224],
          ['2026-12', 80],
        ],
        212,
      ),
    );
    expect(usual).toEqual({ amount: 212, from: '2026-09', to: '2026-11' });
    expect(monthRange(usual as NonNullable<typeof usual>, 'en')).toBe('Sep–Nov');
  });

  it('shows nothing before a full month has a row, or when a month is unrated', () => {
    expect(usualSpending(summary([['2026-12', 80]], null))).toBeNull();
    expect(usualSpending(summary([['2026-11', 100]], null))).toBeNull();
    expect(usualSpending(undefined)).toBeNull();
  });

  it('adds the year when the months span two', () => {
    const range = monthRange({ amount: 1, from: '2025-11', to: '2026-02' }, 'en');
    expect(range).toBe('Nov 2025–Feb 2026');
  });
});
