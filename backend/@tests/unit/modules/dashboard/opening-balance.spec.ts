import { accountBalances, spendableBalance } from '@/modules/dashboard/opening-balance';

const ROW_DAY = '2026-05-02';
const OPENING_USD = 2000;
const SPENT_JPY = 10_000;
const RATE_ON_ROW_DAY = 0.0065;
const EXPECTED_USD = OPENING_USD - SPENT_JPY * RATE_ON_ROW_DAY;

/** One USD account with one yen row on it, as `walletLedgers` reads it. */
function createRepository() {
  const ledger: Record<string, any> = {};
  for (const method of ['select', 'addSelect', 'where', 'andWhere', 'groupBy', 'addGroupBy', 'orderBy']) {
    ledger[method] = vi.fn(() => ledger);
  }
  ledger.getRawMany = vi.fn(async () => [
    { walletId: 'wallet-1', currency: 'JPY', date: ROW_DAY, net: String(-SPENT_JPY), count: '1' },
  ]);
  const query = vi.fn(async (sql: string) =>
    sql.includes('COUNT(*)')
      ? [{ count: 1 }]
      : sql.includes('initial_balance')
        ? [{ id: 'wallet-1', name: 'Checking', currency: 'USD', initial_balance: String(OPENING_USD) }]
        : [],
  );
  return { createQueryBuilder: vi.fn(() => ledger), query } as any;
}

const exchangeRates = {
  getRateOrNull: vi.fn(async (from: string, to: string, date: string) =>
    from === 'JPY' && to === 'USD' && date === ROW_DAY ? RATE_ON_ROW_DAY : null,
  ),
} as any;

describe('account balances', () => {
  it('converts a row in another currency at the rate of its own day', async () => {
    const [account] = await accountBalances(createRepository(), exchangeRates, 'workspace-1', [
      'checking',
    ]);

    expect(account).toMatchObject({ id: 'wallet-1', currency: 'USD' });
    expect(account.balance).toBeCloseTo(EXPECTED_USD, 2);
    expect(exchangeRates.getRateOrNull).toHaveBeenCalledWith('JPY', 'USD', ROW_DAY, 'workspace-1');
  });

  it('the opening balance starts from the same converted balance, not the row 1:1', async () => {
    const balance = await spendableBalance(createRepository(), exchangeRates, 'workspace-1', {
      convert: async amount => Number(amount),
      allTime: async () => Number.NaN,
    });

    expect(balance).toBeCloseTo(EXPECTED_USD, 2);
  });
});
