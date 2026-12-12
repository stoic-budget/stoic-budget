import { type TrendSums, trendResponse } from '@/modules/dashboard/trend-response';

const days = [{ date: '2026-01-10', income: 100, expense: 40 }];

const sums = (notCountedRates: string[]): TrendSums => ({
  categories: [{ name: 'Services', color: null, icon: null, amount: 40, count: 1 }],
  counterparties: [{ name: 'ACME Studio', amount: 100, count: 1 }],
  totals: { income: 100, expense: 40, rows: 3 },
  notCountedRates,
});

describe('trends without a rate', () => {
  it('answers unknown totals and no days, lists or forecast, naming the currencies', () => {
    const answer = trendResponse(sums(['XYZ']), days, days, ['XYZ']);

    expect(answer.sources.statements).toEqual({ income: null, expense: null, rows: 3 });
    expect([answer.dailyTrend, answer.forecast, answer.categories, answer.counterparties]).toEqual([
      [],
      [],
      [],
      [],
    ]);
    expect(answer.notCountedRates).toEqual(['XYZ']);
  });

  it('keeps the period and drops only the forecast when its longer history lacks a rate', () => {
    const answer = trendResponse(sums([]), days, days, ['XYZ']);

    expect(answer.sources.statements.expense).toBe(40);
    expect(answer.dailyTrend).toEqual(days);
    expect(answer.forecast).toEqual([]);
  });
});
