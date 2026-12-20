import { describe, expect, it } from 'vitest';
import { toEditableTransaction } from './editHelpers';

type Listed = Parameters<typeof toEditableTransaction>[0];

describe('toEditableTransaction', () => {
  // Only the fields the mapping reads; the rest of a listed row does not matter here.
  const listed = (over: Partial<Listed>) =>
    ({
      id: 'row-1',
      transactionDate: '2026-09-01',
      isVerified: false,
      counterpartyName: 'ACME Store',
      paymentPurpose: 'Wireless Buds',
      currency: 'USD',
      transactionType: 'expense',
      debit: '12.50',
      credit: null,
      transferPairId: null,
      ...over,
    }) as Listed;

  it('keeps whether the row is pending or a duplicate, so the editor asks no category of it', () => {
    const row = toEditableTransaction(listed({ isPending: true, isDuplicate: true }));
    expect(row.isPending).toBe(true);
    expect(row.isDuplicate).toBe(true);
    expect(toEditableTransaction(listed({ isPending: false })).isPending).toBe(false);
  });
});
