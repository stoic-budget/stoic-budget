import { LedgerReportsService } from '@/modules/ledger/ledger-reports.service';

/** A revaluation moves only the base currency: its line has no debit or credit of its own. */
describe('account card of a revaluation line', () => {
  const card = async (base_debit: string, base_credit: string) => {
    const line = {
      entry_id: 'e-1',
      line_no: 1,
      entry_no: '7',
      entry_date: '2026-03-31',
      memo: null,
      source: 'revaluation',
      debit: '0.0000',
      credit: '0.0000',
      currency: 'USD',
      base_debit,
      base_credit,
      running: '0',
      total: '1',
    };
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ balance: '0' }])
      .mockResolvedValueOnce([line])
      .mockResolvedValueOnce([{ balance: '0' }]);
    const service = Object.create(LedgerReportsService.prototype);
    service.prepare = async () => ({ baseCurrency: 'EUR', freshness: null });
    service.accountRepository = {
      findOne: async () => ({ id: 'a-1', accountType: 'asset' }),
      query,
    };
    const ledger = await service.accountLedger('ws-1', 'a-1', { dateTo: '2026-03-31' });
    return ledger.lines[0];
  };

  it('shows a base-currency debit as a debit', async () => {
    expect(await card('25.0000', '0.0000')).toMatchObject({ side: 'debit', baseAmount: '25.00' });
  });

  it('shows a base-currency credit as a credit', async () => {
    expect(await card('0.0000', '25.0000')).toMatchObject({ side: 'credit', baseAmount: '25.00' });
  });
});
