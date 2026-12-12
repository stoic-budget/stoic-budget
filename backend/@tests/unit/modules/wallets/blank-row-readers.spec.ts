import { statementCashSeries } from '@/modules/balance/balance-cash-series';
import { walletCashSeries } from '@/modules/balance/balance-wallet-series';
import { retainedEarnings } from '@/modules/balance/retained-earnings';
import { coveredRowsBalances, unassignedBalances, unassignedRowsSeries } from '@/modules/balance/unassigned-rows';
import { rowsJustAfter } from '@/modules/wallets/balance-check-queries';
import { walletLedgers } from '@/modules/wallets/wallet-ledger';

/** A row with no currency code, in a workspace whose own currency has no rate to anything else. */
const BLANK = '';
const DAY = '2026-12-10';

/** A query builder whose every step returns itself and whose end reads `rows`; `.query` reads `raw`. */
const repoOf = (rows: unknown[], raw: unknown[] = []) => {
  const builder: Record<string, unknown> = new Proxy(
    { getRawMany: async () => rows },
    { get: (target, key) => (key in target ? (target as never)[key] : () => builder) },
  );
  return { createQueryBuilder: () => builder, query: vi.fn(async () => raw) } as never;
};

const ratesOf = (own = 'EUR') =>
  ({ getRateOrNull: vi.fn(async () => null), workspaceCurrency: vi.fn(async () => own) }) as never;

describe('every reader counts a row with no currency code in the workspace currency', () => {
  it('lists the rows after the check date with an amount, not a dash', async () => {
    const rows = [{ id: 'r1', date: DAY, currency: BLANK, net: '-12', payee: 'ACME Store' }];

    const later = await rowsJustAfter(repoOf(rows), ratesOf(), {
      workspaceId: 'ws-1',
      wallet: { id: 'w1', currency: 'EUR' },
      date: '2026-12-09',
    } as never, null);

    expect(later[0].amount).toBe(-12);
  });

  it('counts it in the balance sheet retained earnings', async () => {
    const rows = [{ currency: BLANK, totalCredit: '0', totalDebit: '30' }];

    const earnings = await retainedEarnings(
      { transactions: repoOf(rows), exchangeRates: ratesOf() },
      'ws-1',
      DAY,
    );

    expect([...earnings]).toEqual([['EUR', -30]]);
  });

  it('counts rows booked to no account in the accounts totals', async () => {
    const raw = [{ currency: BLANK, balance: '-30' }];

    const rows = await unassignedBalances(repoOf([], raw), ratesOf(), 'ws-1');

    expect(rows).toEqual([{ currency: 'EUR', balance: '-30' }]);
  });

  it('counts rows booked to no account in the net worth series and under a closing balance', async () => {
    const raw = [{ currency: BLANK, date: DAY, net: '-30' }];

    const series = await unassignedRowsSeries(
      { transactions: repoOf([], raw), exchangeRates: ratesOf() },
      'ws-1',
      [DAY],
    );
    const covered = await coveredRowsBalances(repoOf([], [{ currency: BLANK, net: '-30' }]), ratesOf(), 'ws-1', DAY);

    expect(series.get(DAY)?.get('EUR')).toBe(-30);
    expect(covered.get('EUR')).toBe(-30);
  });

  it('counts a statement closing balance without a currency', async () => {
    const rows = [
      { bankName: 'ACME Bank', accountNumber: '1', currency: null, balanceEnd: '100', date: DAY },
    ];

    const series = await statementCashSeries(repoOf(rows), ratesOf(), 'ws-1', [DAY]);

    expect(series.get(DAY)?.get('EUR')).toBe(100);
  });
});

describe('accounts, net worth and the balance sheet agree on blank rows', () => {
  it('reads a blank row in an account and one in no account in the same currency', async () => {
    const inAccount = { walletId: 'w1', date: DAY, currency: BLANK, credit: '0', debit: '55' };
    const noAccount = { currency: BLANK, date: DAY, net: '-30' };
    const left = new Map<string, string>();

    const [ledger] = [
      (
        await walletLedgers(
          repoOf([{ walletId: 'w1', currency: BLANK, date: DAY, net: '-55', count: '1' }]),
          ratesOf(),
          'ws-1',
          [{ id: 'w1', currency: 'EUR' }] as never,
        )
      ).get('w1'),
    ];
    const outside = await unassignedBalances(repoOf([], [{ currency: BLANK, balance: '-30' }]), ratesOf(), 'ws-1');
    const cash = await walletCashSeries(
      { transactions: repoOf([inAccount]), exchangeRates: ratesOf() },
      'ws-1',
      [{ id: 'w1', currency: 'EUR', initialBalance: '100' } as never],
      [DAY],
      left,
    );
    const unassigned = await unassignedRowsSeries(
      { transactions: repoOf([], [noAccount]), exchangeRates: ratesOf() },
      'ws-1',
      [DAY],
    );
    const sheet = await retainedEarnings(
      { transactions: repoOf([{ currency: BLANK, totalCredit: '0', totalDebit: '85' }]), exchangeRates: ratesOf() },
      'ws-1',
      DAY,
    );

    const accountsTotal = 100 + (ledger?.net ?? 0) + Number(outside[0].balance);
    const netWorthCash = (cash.get(DAY)?.get('EUR') ?? 0) + (unassigned.get(DAY)?.get('EUR') ?? 0);
    expect(accountsTotal).toBe(15);
    expect(netWorthCash).toBe(accountsTotal);
    expect(sheet.get('EUR')).toBe(-85);
    expect([...left]).toEqual([]);
  });
});
