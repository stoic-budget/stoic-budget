import { CryptoBalanceService } from '../../../../src/modules/crypto/crypto-balance.service';

const WORKSPACE = 'ws-1';

/**
 * Snapshots as a sync wrote them; a day without a USD rate was written in USD (#787).
 * `curve`: the USD->EUR quotes on record, as getRateCurve answers them.
 */
function build(
  snapshots: Array<{ date: string; amount: string; currency: string }>,
  curve: Array<{ date: string; rate: number }>,
) {
  const rows = snapshots.map(row => ({
    workspaceId: WORKSPACE,
    snapshotDate: row.date,
    amount: row.amount,
    currency: row.currency,
  }));
  const accountRepo = { findOne: vi.fn(async () => ({ id: 'acc-crypto' })) };
  const snapshotRepo = {
    find: vi.fn(async () => rows),
    findOne: vi.fn(async () => rows[rows.length - 1] ?? null),
  };
  const holdingsService = {
    getWorkspaceCurrency: vi.fn(async () => 'EUR'),
    getWorkspaceTimeZone: vi.fn(async () => 'UTC'),
  };
  const exchangeRatesService = {
    getRateCurve: vi.fn(async () => curve),
    getRateOrNull: vi.fn(async () => null),
  };
  const service = new CryptoBalanceService(
    accountRepo as never,
    snapshotRepo as never,
    {} as never,
    {} as never,
    holdingsService as never,
    exchangeRatesService as never,
  );
  return { service, exchangeRatesService };
}

describe('CryptoBalanceService history and a snapshot in another currency (#787)', () => {
  it('converts USD snapshots at their own day\'s rate with one rate curve, not a lookup per day', async () => {
    const { service, exchangeRatesService } = build(
      [
        { date: '2026-03-01', amount: '100', currency: 'EUR' },
        { date: '2026-03-02', amount: '200', currency: 'USD' },
        { date: '2026-03-03', amount: '200', currency: 'USD' },
        { date: '2026-03-04', amount: '300', currency: 'USD' },
      ],
      [
        { date: '2026-03-01', rate: 0.5 },
        { date: '2026-03-04', rate: 0.6 },
      ],
    );

    const history = await service.getHistory(WORKSPACE, 90);

    expect(history).toEqual({
      currency: 'EUR',
      series: [
        { date: '2026-03-01', value: 100 },
        { date: '2026-03-02', value: 100 },
        { date: '2026-03-03', value: 100 },
        { date: '2026-03-04', value: 180 },
      ],
    });
    expect(exchangeRatesService.getRateCurve).toHaveBeenCalledTimes(1);
    expect(exchangeRatesService.getRateCurve).toHaveBeenCalledWith('USD', 'EUR', '2026-03-02', '2026-03-04', WORKSPACE);
    expect(exchangeRatesService.getRateOrNull).not.toHaveBeenCalled();
  });

  it('leaves a snapshot without any rate null and names its currency', async () => {
    const { service } = build([{ date: '2026-03-02', amount: '200', currency: 'USD' }], []);

    await expect(service.getHistory(WORKSPACE, 90)).resolves.toEqual({
      currency: 'EUR',
      series: [{ date: '2026-03-02', value: null }],
      missingRates: ['USD'],
    });
    await expect(service.portfolioBefore(WORKSPACE, '2026-04-01')).resolves.toEqual({
      portfolioValue: null,
      missingRates: ['USD'],
    });
  });

  it('asks for no rate when every snapshot is in the workspace currency', async () => {
    const { service, exchangeRatesService } = build(
      [{ date: '2026-03-01', amount: '100', currency: 'EUR' }],
      [],
    );

    await expect(service.portfolioBefore(WORKSPACE, '2026-04-01')).resolves.toEqual({ portfolioValue: 100 });
    expect(exchangeRatesService.getRateCurve).not.toHaveBeenCalled();
    expect(exchangeRatesService.getRateOrNull).not.toHaveBeenCalled();
  });
});
