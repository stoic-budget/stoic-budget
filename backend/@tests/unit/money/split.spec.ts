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

describe('checking and spreading a split in the money core', () => {
  it('accepts parts within one minor unit of the total and names the remainder', async () => {
    const { checkSplit } = await import('../../../src/contracts/money/split');
    expect(checkSplit(100, [99.99], 'EUR')).toMatchObject({ balanced: true, remaining: 0.01 });
    expect(checkSplit(100, [99.98], 'EUR')).toMatchObject({ balanced: false });
    expect(checkSplit(1500, [1000, 499], 'JPY')).toMatchObject({ balanced: true, remaining: 1 });
    expect(checkSplit(1500, [1000, 498], 'JPY').balanced).toBe(false);
    expect(checkSplit(1, [0.333, 0.667], 'KWD').balanced).toBe(true);
  });

  it('spreads an even split with the remainder on the last row', async () => {
    const { distributeEvenAmounts } = await import('../../../src/contracts/money/split');
    expect(distributeEvenAmounts(10, 3, 2)).toEqual(['3.33', '3.33', '3.34']);
    expect(distributeEvenAmounts(1000, 3, 0)).toEqual(['333', '333', '334']);
  });
});
