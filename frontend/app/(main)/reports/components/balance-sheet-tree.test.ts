import { describe, expect, it } from 'vitest';
import type { BalanceAccountNode } from '@/app/lib/contracts';
import { collectEditableValues } from './balance-sheet-tree';

const account = (id: string, amount: number): BalanceAccountNode =>
  ({ id, name: id, amount, children: [], isEditable: true }) as unknown as BalanceAccountNode;

describe('collectEditableValues', () => {
  it('fills each input with the digits the amount is stored in (a yen keeps its hundredths)', () => {
    const values: Record<string, string> = {};
    collectEditableValues([account('cash', 12.3456)], values, 'KWD');
    collectEditableValues([account('gold', 1234.5)], values, 'JPY');
    collectEditableValues([account('card', 12.345)], values, 'EUR');

    expect(values).toEqual({ cash: '12.346', gold: '1234.50', card: '12.35' });
  });
});
