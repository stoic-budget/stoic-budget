import { describe, expect, it } from 'vitest';
import { groupLineItemsIntoParts } from '../../../src/contracts/money/split';

const item = (description: string, amount: number, categoryId: string | null) => ({
  description,
  amount,
  categoryId,
});

describe('splitting a receipt into parts in the money core', () => {
  it('shares tax and rounding over the groups and puts the residue on the last part', () => {
    const parts = groupLineItemsIntoParts(
      [item('Bread', 3.33, 'food'), item('Milk', 3.33, 'food'), item('Soap', 3.34, 'home')],
      11,
      null,
      'EUR',
    );
    expect(parts.map(part => part.categoryId)).toEqual(['food', 'home']);
    expect(parts.reduce((sum, part) => sum + part.amount, 0)).toBeCloseTo(11, 10);
  });

  it('works in whole yen and in three-decimal dinars', () => {
    const yen = groupLineItemsIntoParts([item('A', 100, 'a'), item('B', 200, 'b')], 1000, null, 'JPY');
    expect(yen.map(part => part.amount)).toEqual([667, 333]);
    const dinar = groupLineItemsIntoParts([item('A', 1, 'a'), item('B', 2, 'b')], 1, null, 'KWD');
    expect(dinar.reduce((sum, part) => sum + part.amount, 0)).toBeCloseTo(1, 10);
  });

  it('joins a line with no category to the fallback', () => {
    const parts = groupLineItemsIntoParts([item('A', 5, null)], 5, 'misc', 'EUR');
    expect(parts).toEqual([{ categoryId: 'misc', amount: 5, items: ['A'] }]);
  });
});
