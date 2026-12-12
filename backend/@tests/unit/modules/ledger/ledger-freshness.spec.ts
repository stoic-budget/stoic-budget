import { ledgerFreshness } from '@/modules/ledger/ledger-freshness';

describe('ledger freshness when the rate lookup fails', () => {
  it('names the currency and is not up to date, instead of failing the report', async () => {
    const repository = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('count(*)')) return [{ n: '0', openings: true }];
        if (sql.includes('FX_RATE_MISSING')) return [];
        return [{ currency: 'USD', date: '2026-03-02' }];
      }),
    };
    const posting = { rateFor: vi.fn().mockRejectedValue(new Error('rates down')) };

    await expect(
      ledgerFreshness(repository as never, posting as never, 'ws-1', 'EUR', 0),
    ).resolves.toMatchObject({ upToDate: false, missingRates: ['USD'] });
  });
});
