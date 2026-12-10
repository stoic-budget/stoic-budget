import type { Mock } from 'vitest';
import { EffectRuntime } from '@/common/effect/effect-runtime';
import { CryptoPriceService, PriceUnavailableError } from '@/modules/crypto/crypto-price.service';
import { CryptoSyncService } from '@/modules/crypto/crypto-sync.service';
import type { ChainTransfer } from '@/modules/crypto/crypto-transfer.mapper';
import { withLockedWallet } from '../../../helpers/locked-wallet-mock';

/**
 * #692: the free price source serves 365 days of history. Old transfers must
 * still reach the books, and a rate limit must cost the old history, not the
 * rows of last week. Invented wallet, mocked price answers, no live calls.
 */
const DAY_MS = 86_400_000;
const WALLET_ADDRESS = '0x1111111111111111111111111111111111111111';
const SENDER = '0x2222222222222222222222222222222222222222';
const RECENT_PRICE = 3000;

const daysAgo = (days: number): number => Math.floor((Date.now() - days * DAY_MS) / 1000);
const dateOnly = (seconds: number): string => new Date(seconds * 1000).toISOString().slice(0, 10);

function received(hash: string, timestamp: number, amount: string): ChainTransfer {
  return { hash, timestamp, asset: 'ETH', amount, direction: 'in', counterparty: SENDER };
}

/** Price cache in memory: what `exchange_rates` would hold. */
function priceRepo(cached: Map<string, number>) {
  return {
    findOne: vi.fn(async ({ where }: { where: { rateDate: Date } }) => {
      const rate = cached.get(where.rateDate.toISOString().slice(0, 10));
      return rate === undefined ? null : { rate: String(rate) };
    }),
    createQueryBuilder: vi.fn(() => ({
      insert: vi.fn().mockReturnThis(),
      into: vi.fn().mockReturnThis(),
      values: vi.fn((rows: { rateDate: Date; rate: number } | { rateDate: Date; rate: number }[]) => {
        for (const row of Array.isArray(rows) ? rows : [rows]) {
          cached.set(row.rateDate.toISOString().slice(0, 10), row.rate);
        }
        return { orIgnore: vi.fn().mockReturnThis(), execute: vi.fn().mockResolvedValue({}) };
      }),
    })),
  };
}

function setup(transfers: ChainTransfer[], cached = new Map<string, number>()) {
  const written: Array<Record<string, unknown>> = [];
  const transactionRepo = {
    // None of the waiting movements is stored.
    query: vi.fn(async () => []),
    find: vi.fn().mockResolvedValue([]),
    update: vi.fn(),
    createQueryBuilder: vi.fn(() => ({
      insert: vi.fn().mockReturnThis(),
      into: vi.fn().mockReturnThis(),
      values: vi.fn((row: Record<string, unknown>) => {
        written.push(row);
        return {
          orIgnore: vi.fn().mockReturnThis(),
          execute: vi.fn().mockResolvedValue({ raw: [{ id: `row-${written.length}` }] }),
        };
      }),
    })),
  };
  const walletRepo = withLockedWallet({ update: vi.fn() }, transactionRepo);
  const workspaceRepo = { findOne: vi.fn().mockResolvedValue({ id: 'ws-1', currency: 'USD' }) };
  const exchangeRates = { getRateOrNull: vi.fn().mockResolvedValue(1) };
  const balanceService = { writePortfolioSnapshot: vi.fn().mockResolvedValue(undefined) };
  const pairing = { detectAndApply: vi.fn().mockResolvedValue({ found: 0, paired: 0 }) };
  const prices = new CryptoPriceService(priceRepo(cached) as never, new EffectRuntime());

  const service = new CryptoSyncService(
    walletRepo as never,
    transactionRepo as never,
    workspaceRepo as never,
    prices,
    exchangeRates as never,
    {} as never,
    {} as never,
    {} as never,
    pairing as never,
    balanceService as never,
  );
  (service as unknown as { readChain: () => Promise<unknown> }).readChain = async () => ({
    balances: [{ asset: 'ETH', amount: '10.1' }],
    transfers,
  });
  const wallet = {
    id: 'wallet-1',
    workspaceId: 'ws-1',
    chainId: 1,
    address: WALLET_ADDRESS,
    connectedByUserId: 'user-1',
  };
  return { service, wallet, written, walletRepo, balanceService, pairing, exchangeRates };
}

describe('CryptoSyncService with history older than the free price window (#692)', () => {
  let fetchMock: Mock;

  beforeEach(() => {
    fetchMock = vi.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('names the currency of a transfer left out for want of a rate', async () => {
    const recent = received('0xrecent', daysAgo(30), '0.1');
    const cached = new Map([[dateOnly(recent.timestamp), RECENT_PRICE]]);
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ prices: [] })));
    const { service, wallet, written, exchangeRates } = setup([recent], cached);
    exchangeRates.getRateOrNull.mockResolvedValue(null);
    (service as unknown as { workspaceRepo: { findOne: Mock } }).workspaceRepo.findOne
      .mockResolvedValue({ id: 'ws-1', currency: 'XTS' });

    const result = await service.syncWallet(wallet as never);

    expect(written).toEqual([]);
    expect(result).toEqual({ imported: 0, skipped: 1, missingRates: ['USD'] });
  });

  it('books an old purchase without an amount instead of dropping it, and primes only the served window', async () => {
    const old = received('0xold', daysAgo(800), '10');
    const recent = received('0xrecent', daysAgo(30), '0.1');
    fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ prices: [[recent.timestamp * 1000, RECENT_PRICE]] }), {
          status: 200,
        }),
    );
    const { service, wallet, written } = setup([old, recent]);

    const result = await service.syncWallet(wallet as never);

    // One range request, and it does not reach past what the free tier serves.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const from = Number(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('from'));
    expect(from).toBeGreaterThan(daysAgo(365));
    expect(result).toEqual({ imported: 2, skipped: 0 });
    const oldRow = written.find(row => row.cryptoTxHash === '0xold');
    expect(oldRow).toMatchObject({ cryptoAmount: '10', amount: null, credit: null });
    expect(String(oldRow?.paymentPurpose)).toContain('no price for this date');
    expect(written.find(row => row.cryptoTxHash === '0xrecent')).toMatchObject({
      amount: 0.1 * RECENT_PRICE,
    });
  });

  it('skips a recent transfer the source has not priced, rather than booking it without an amount', async () => {
    // Inside the free window a missing price may come later: main's skip-and-retry.
    const recent = received('0xrecent', daysAgo(10), '1');
    fetchMock.mockImplementation(async (input: RequestInfo | URL) =>
      String(input).includes('market_chart')
        ? new Response(JSON.stringify({ prices: [] }), { status: 200 })
        : new Response('{}', { status: 404 }),
    );
    const { service, wallet, written } = setup([recent]);

    await expect(service.syncWallet(wallet as never)).resolves.toEqual({ imported: 0, skipped: 1 });
    expect(written).toEqual([]);
  });

  it('still pairs with the bank when pairing exchange moves fails (#695)', async () => {
    const recent = received('0xrecent', daysAgo(30), '0.1');
    fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ prices: [[recent.timestamp * 1000, RECENT_PRICE]] }), {
          status: 200,
        }),
    );
    // The mocked repository has no `query`: exchange move pairing throws inside.
    const { service, wallet, pairing } = setup([recent]);

    await expect(service.syncWallet(wallet as never)).resolves.toEqual({ imported: 1, skipped: 0 });
    expect(pairing.detectAndApply).toHaveBeenCalledWith('ws-1');
  });

  it('does not ask again for an old date on the next sync', async () => {
    const old = received('0xold', daysAgo(800), '10');
    const { service, wallet } = setup([old]);

    await service.syncWallet(wallet as never);
    await service.syncWallet(wallet as never);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lands the newest rows first under a rate limit and still writes the snapshot', async () => {
    const newest = received('0xnewest', daysAgo(2), '0.1');
    const older = received('0xolder', daysAgo(40), '0.2');
    const oldest = received('0xoldest', daysAgo(80), '0.3');
    // Only the newest day is cached; every request is refused for a minute.
    const cached = new Map([[dateOnly(newest.timestamp), RECENT_PRICE]]);
    fetchMock.mockImplementation(
      async () => new Response('{}', { status: 429, headers: { 'retry-after': '60' } }),
    );
    const { service, wallet, written, walletRepo, balanceService } = setup(
      [oldest, older, newest],
      cached,
    );

    await expect(service.syncWallet(wallet as never)).rejects.toBeInstanceOf(
      PriceUnavailableError,
    );

    expect(written.map(row => row.cryptoTxHash)).toEqual(['0xnewest']);
    expect(walletRepo.update).toHaveBeenCalledWith(
      'wallet-1',
      expect.objectContaining({ lastSyncError: expect.stringContaining('CoinGecko') }),
    );
    expect(balanceService.writePortfolioSnapshot).toHaveBeenCalledWith('ws-1', 'user-1');
  });
});
