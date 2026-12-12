import { describe, expect, it, vi } from 'vitest';
import { unratedInvoiceRows } from '../../../../src/modules/tax/unrated-invoice-rows';

vi.mock('../../../../src/modules/payables/invoice-payment-parts', () => ({
  invoicePartsOf: async () => ({ noRate: 'USD' }),
}));

describe('unratedInvoiceRows with a row whose currency code is blank', () => {
  it.each([
    ['empty', ''],
    ['spaces only', '  '],
  ])('counts a %s code in the workspace currency and names no currency ""', async (_name, code) => {
    const row = {
      id: 'tx-1',
      currency: code,
      taxSource: 'parsed',
      taxAmount: null,
      transactionDate: new Date('2026-03-02'),
      counterpartyName: 'ACME Store',
      verifiedAt: null,
    };
    const transactions = {
      find: async () => [row],
      manager: { query: async () => [], exists: async () => false },
    };
    const rates = {
      workspaceCurrency: async () => 'EUR',
      getRateOrNull: async () => null,
    };

    const { missing } = await unratedInvoiceRows(
      transactions as never,
      'ws-1',
      '2026-01-01',
      '2026-12-31',
      { rates: rates as never, currency: 'EUR' },
    );

    expect(missing.map(gap => gap.currency)).toEqual(['USD']);
  });
});
