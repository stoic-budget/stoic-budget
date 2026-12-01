import { CryptoBalanceService } from '../../../../src/modules/crypto/crypto-balance.service';

const WORKSPACE = 'ws-1';

/** Snapshots as a sync wrote them; a day without a USD rate was written in USD (#787). */
function build(snapshots: Array<{ date: string; amount: string; currency: string }>, rate: number | null) {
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
  const holdingsService = { getWorkspaceCurrency: vi.fn(async () => 'EUR') };
  const exchangeRatesService = { getRateOrNull: vi.fn(async () => rate) };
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
  it('converts a USD snapshot at its own day\'s rate and names nothing', async () => {
    const { service, exchangeRatesService } = build(
      [
        { date: '2026-03-01', amount: '100', currency: 'EUR' },
        { date: '2026-03-02', amount: '200', currency: 'USD' },
      ],
      0.5,
    );

    const history = await service.getHistory(WORKSPACE, 90);

    expect(history).toEqual({
      currency: 'EUR',
      series: [
        { date: '2026-03-01', value: 100 },
        { date: '2026-03-02', value: 100 },
      ],
    });
    expect(exchangeRatesService.getRateOrNull).toHaveBeenCalledWith('USD', 'EUR', '2026-03-02', WORKSPACE);
  });

  it('keeps a snapshot without any rate at face value and names its currency', async () => {
    const { service } = build([{ date: '2026-03-02', amount: '200', currency: 'USD' }], null);

    await expect(service.getHistory(WORKSPACE, 90)).resolves.toEqual({
      currency: 'EUR',
      series: [{ date: '2026-03-02', value: 200 }],
      missingRates: ['USD'],
    });
    await expect(service.portfolioBefore(WORKSPACE, '2026-04-01')).resolves.toEqual({
      portfolioValue: 200,
      missingRates: ['USD'],
    });
  });

  it('asks for no rate when every snapshot is in the workspace currency', async () => {
    const { service, exchangeRatesService } = build(
      [{ date: '2026-03-01', amount: '100', currency: 'EUR' }],
      null,
    );

    await expect(service.portfolioBefore(WORKSPACE, '2026-04-01')).resolves.toEqual({ portfolioValue: 100 });
    expect(exchangeRatesService.getRateOrNull).not.toHaveBeenCalled();
  });
});
