import { describe, expect, it } from 'vitest';
import { groupSplitItems } from './receipt-split-groups';

describe('groupSplitItems', () => {
  it('groups by category and spreads tax over the parts in proportion', () => {
    const parts = groupSplitItems(
      [
        { description: 'Milk', amount: 2, categoryId: 'food' },
        { description: 'Bread', amount: 3, categoryId: 'food' },
        { description: 'Shampoo', amount: 4, categoryId: 'home' },
      ],
      10,
      null,
      'EUR',
    );

    expect(parts).toEqual([
      { categoryId: 'food', amount: 5.56, items: ['Milk', 'Bread'] },
      { categoryId: 'home', amount: 4.44, items: ['Shampoo'] },
    ]);
  });

  it('always sums to the transaction amount to the cent', () => {
    const parts = groupSplitItems(
      [
        { description: 'A', amount: 1, categoryId: 'a' },
        { description: 'B', amount: 1, categoryId: 'b' },
        { description: 'C', amount: 1, categoryId: 'c' },
      ],
      10,
      null,
      'EUR',
    );

    expect(parts.reduce((sum, part) => sum + part.amount, 0)).toBeCloseTo(10, 2);
  });
});

describe('a preview that books what the server books', () => {
  const lines = (...entries: Array<[number, string | null]>) =>
    entries.map(([amount, categoryId], index) => ({ description: `line ${index}`, amount, categoryId }));

  it('puts a line without a category into the fallback part', () => {
    const parts = groupSplitItems(lines([6, 'food'], [4, null]), 10, 'food', 'EUR');

    expect(parts).toEqual([{ categoryId: 'food', amount: 10, items: ['line 0', 'line 1'] }]);
  });

  it.each([
    ['JPY', 659, [300, 200, 100], [330, 220, 109]],
    ['KWD', 12.345, [8, 4.345], [8, 4.345]],
    ['EUR', 10, [5, 4], [5.56, 4.44]],
  ])('splits in the digits of %s', (currency, total, amounts, expected) => {
    const entries = amounts.map((amount, index) => [amount, `c${index}`] as [number, string]);

    expect(groupSplitItems(lines(...entries), total, null, currency).map(part => part.amount)).toEqual(
      expected,
    );
  });
});
