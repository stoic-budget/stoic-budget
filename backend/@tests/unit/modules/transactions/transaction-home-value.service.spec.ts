import { TransactionHomeValueService } from '@/modules/transactions/services/transaction-home-value.service';

/** A foreign row in the workspace currency: rounded like every converted row, rate kept readable. */
describe('TransactionHomeValueService', () => {
  const row = (amount: number, currency = 'ZZQ') => ({
    debit: amount,
    credit: null,
    currency,
    transactionDate: new Date(2026, 11, 3),
  });
  const service = (home: string, rate: number | null, transaction: ReturnType<typeof row>) =>
    new TransactionHomeValueService(
      { findOneFor: vi.fn(async () => transaction) } as never,
      {
        workspaceCurrency: vi.fn(async () => home),
        workspaceTimeZone: vi.fn(async () => 'UTC'),
        getRateOrNull: vi.fn(async () => rate),
      } as never,
    );
  const homeValue = (home: string, rate: number | null, transaction: ReturnType<typeof row>) =>
    service(home, rate, transaction).homeValue('tx-1', 'ws-1', null);

  it("rounds in the home currency's own units: whole yen, three-decimal dinars", async () => {
    const yen = await homeValue('JPY', 1.2345, row(1000));
    const dinar = await homeValue('KWD', 0.3, row(41.1523));

    expect(yen.value?.amount).toBe(1235);
    expect(dinar.value?.amount).toBe(12.346);
  });

  it('keeps a tiny rate readable instead of rounding it to 0', async () => {
    const { value } = await homeValue('USD', 0.0000003, row(1_000_000));

    expect(value?.rate).toBe(0.0000003);
    expect(value?.amount).toBe(0.3);
  });

  it('names the day with no rate and gives no figure', async () => {
    const { value } = await homeValue('USD', null, row(50));

    expect(value).toMatchObject({
      amount: null,
      rate: null,
      day: '2026-12-03',
      missing: [{ currency: 'ZZQ', firstDay: '2026-12-03' }],
    });
  });

  it('has nothing to say for a row in the home currency', async () => {
    expect((await homeValue('USD', 1, row(10, 'USD'))).value).toBeNull();
  });
});
