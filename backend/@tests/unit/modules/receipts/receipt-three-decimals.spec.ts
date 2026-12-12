import { TransactionType } from '../../../../src/entities/transaction.entity';
import { withLedgerSides } from '../../../../src/modules/receipts/helpers/booked-row';
import { groupLineItemsIntoParts } from '../../../../src/modules/receipts/services/receipt-split.util';

describe('a receipt booked in a currency with three decimals', () => {
  it('keeps its fils', () => {
    const row = withLedgerSides({
      amount: 12.345,
      currency: 'KWD',
      transactionType: TransactionType.EXPENSE,
    });

    expect(row).toMatchObject({ amount: 12.345, debit: 12.345, credit: null });
  });

  it('rounds a euro as before', () => {
    expect(withLedgerSides({ amount: 12.345, currency: 'EUR' }).amount).toBe(12.35);
  });
});

describe('a receipt split in the digits of its currency', () => {
  const lines = (...amounts: number[]) =>
    amounts.map((amount, index) => ({
      description: `line ${index}`,
      amount,
      categoryId: `category-${index}`,
    }));
  const split = (total: number, currency: string, ...amounts: number[]) =>
    groupLineItemsIntoParts(lines(...amounts), total, null, currency).map(part => part.amount);

  it('gives whole yen that sum to the total', () => {
    const parts = split(659, 'JPY', 300, 200, 100);

    expect(parts.every(Number.isInteger)).toBe(true);
    expect(parts.reduce((sum, amount) => sum + amount, 0)).toBe(659);
  });

  it('keeps fils', () => {
    expect(split(12.345, 'KWD', 8, 4.345)).toEqual([8, 4.345]);
  });

  it('splits a euro to the cent', () => {
    expect(split(10, 'EUR', 5, 4)).toEqual([5.56, 4.44]);
  });
});
