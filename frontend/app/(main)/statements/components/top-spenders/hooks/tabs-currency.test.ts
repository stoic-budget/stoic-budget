import { describe, expect, it } from 'vitest';

/** A receipt in a code that is not a currency is that code in all three tabs, and an empty one the workspace's. */
describe('the currency of a receipt row in the Top tabs', () => {
  const receipt = (currency: string) => ({
    id: 'r1',
    status: 'approved',
    subject: 'ACME Store',
    sender: 'ACME Store',
    receivedAt: '2026-02-10',
    parsedData: { amount: 7, currency, date: '2026-02-10', transactionType: 'expense' },
  });

  it('keeps USDT as USDT, so it has no rate and the tab names it', async () => {
    const { mapReceiptToCategoryRecord } = await import(
      '../../top-categories/helpers/top-categories-mappers'
    );
    const { mapReceiptToMerchantRecord } = await import(
      '../../top-merchants/helpers/top-merchants-mappers'
    );
    const { mapReceiptToRecord: mapReceiptToSpender } = await import('../helpers/top-spenders-mappers');
    const rows = [
      mapReceiptToCategoryRecord(receipt('usdt') as never, 'EUR'),
      mapReceiptToMerchantRecord(receipt('usdt') as never, 'EUR'),
      mapReceiptToSpender(receipt('usdt') as never, 'EUR'),
    ];
    expect(rows.map(row => row?.currencyValue)).toEqual(['USDT', 'USDT', 'USDT']);
  });

  it('reads an empty currency as the workspace’s', async () => {
    const { mapReceiptToMerchantRecord } = await import(
      '../../top-merchants/helpers/top-merchants-mappers'
    );
    expect(mapReceiptToMerchantRecord(receipt('') as never, 'EUR')?.currencyValue).toBe('EUR');
  });
});
