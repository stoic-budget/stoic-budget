import { walletCashSeries } from '@/modules/balance/balance-wallet-series';
import { unconvertedUpTo } from '@/modules/wallets/balance-check-queries';
import { runningBalances, walletLedgers } from '@/modules/wallets/wallet-ledger';

/** A row booked with no currency code, on an account whose currency has no rate to anything else. */
const BLANK = '';
const DAY = '2026-12-10';

/** A query builder whose every step returns itself and whose end reads `rows`; a `.query` reads `raw`. */
const repoOf = (rows: unknown[], raw: unknown[][] = []) => {
  const builder: Record<string, unknown> = {};
  for (const step of [
    'select',
    'addSelect',
    'where',
    'andWhere',
    'leftJoin',
    'groupBy',
    'addGroupBy',
    'orderBy',
  ]) {
    builder[step] = () => builder;
  }
  builder.getRawMany = async () => rows;
  const query = vi.fn();
  for (const answer of raw) query.mockResolvedValueOnce(answer);
  query.mockResolvedValue([]);
  return { createQueryBuilder: () => builder, query } as never;
};

/** Rates that know nothing: any row read in a foreign currency would be left out. */
const ratesOf = (own = 'EUR') =>
  ({
    getRateOrNull: vi.fn(async () => null),
    workspaceCurrency: vi.fn(async () => own),
  }) as never;

describe('a row with no currency code is in the workspace currency', () => {
  it('counts in the account balance instead of leaving the account without one', async () => {
    const rows = [{ walletId: 'w1', currency: BLANK, date: DAY, net: '-55', count: '1' }];

    const ledgers = await walletLedgers(repoOf(rows), ratesOf(), 'ws-1', [
      { id: 'w1', currency: 'EUR' },
    ]);

    expect(ledgers.get('w1')).toMatchObject({ net: -55, unconverted: [], firstUnrated: null });
  });

  it('names no currency as unconverted for the balance check', async () => {
    const rows = [{ currency: BLANK, date: DAY }];

    const missing = await unconvertedUpTo(repoOf(rows), ratesOf(), {
      workspaceId: 'ws-1',
      wallet: { id: 'w1', currency: 'EUR' },
      date: DAY,
    });

    expect(missing).toEqual([]);
  });

  it('keeps a row listed after it with a running balance', async () => {
    const own = [{ id: 'r1', currency: 'EUR', running: '100' }];
    const foreign = [{ id: 'r1', currency: BLANK, date: DAY, net: '-55' }];

    const balances = await runningBalances(repoOf([], [own, foreign]), ratesOf(), 'ws-1', ['w1'], [
      'r1',
    ]);

    expect(balances.get('r1')).toBe('45.00');
  });

  it('counts in the cash series of net worth and leaves nothing out', async () => {
    const rows = [{ walletId: 'w1', date: DAY, currency: BLANK, credit: '0', debit: '55' }];
    const left = new Map<string, string>();

    const series = await walletCashSeries(
      { transactions: repoOf(rows), exchangeRates: ratesOf() },
      'ws-1',
      [{ id: 'w1', currency: 'EUR', initialBalance: '100' } as never],
      [DAY],
      left,
    );

    expect(series.get(DAY)?.get('EUR')).toBe(45);
    expect([...left]).toEqual([]);
  });
});
