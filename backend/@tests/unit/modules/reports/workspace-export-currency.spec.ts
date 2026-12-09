import { mapWorkspaceTransactionRows } from '../../../../src/modules/reports/helpers/workspace-export-rows.util';

const row = (currency: string | null) =>
  ({
    transactionDate: new Date('2026-03-05'),
    counterpartyName: 'ACME Store',
    paymentPurpose: 'Purchase',
    transactionType: 'expense',
    amount: 5,
    currency,
  }) as never;

describe('the workspace export currency column', () => {
  it('names a code that is not a currency exactly as scanned, and an empty one as the installation default', () => {
    const before = process.env.DEFAULT_CURRENCY;
    process.env.DEFAULT_CURRENCY = 'JPY';
    try {
      const rows = mapWorkspaceTransactionRows([row('usdt'), row(''), row('eur')]);

      expect(rows.map(r => r.currency)).toEqual(['usdt', 'JPY', 'EUR']);
    } finally {
      if (before === undefined) delete process.env.DEFAULT_CURRENCY;
      else process.env.DEFAULT_CURRENCY = before;
    }
  });
});
