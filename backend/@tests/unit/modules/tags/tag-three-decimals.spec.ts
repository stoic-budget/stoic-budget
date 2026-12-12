import { summarizeTag, type TagSummaryRow } from '@/modules/tags/tag-summary.util';

const row = (day: string, amount: number): TagSummaryRow => ({
  day,
  type: 'expense',
  categoryId: 'food',
  payeeId: null,
  count: 1,
  amount,
});

describe('a tag page in a currency with three decimals', () => {
  it('ranks a payee in fils too, not in cents', () => {
    const summary = summarizeTag(
      [{ ...row('2026-01-05', 12.345), payeeId: 'p' }],
      { categories: new Map(), payees: new Map([['p', 'ACME Store']]) },
      '2026-02-01',
      'KWD',
    );

    expect(summary.spent).toBe(12.345);
    expect(summary.topPayees).toMatchObject([{ name: 'ACME Store', amount: 12.345 }]);
  });

  it('adds fils instead of rounding to cents', () => {
    const summary = summarizeTag(
      [row('2026-01-05', 1.234), row('2026-01-06', 1.234)],
      { categories: new Map(), payees: new Map() },
      '2026-02-01',
      'KWD',
    );

    expect(summary).toMatchObject({
      spent: 2.468,
      net: -2.468,
      months: [{ month: '2026-01', amount: 2.468 }],
      categories: [{ amount: 2.468 }],
      years: [{ year: 2026, amount: 2.468 }],
    });
  });
});
