/**
 * Integration test — an exchange import that loses no rows, and coins outside the
 * built-in list.
 *
 * Real tables, the real price service, coin resolver and import; CoinGecko is a
 * stubbed `fetch` that answers the way the free tier does, and the rate to the
 * workspace currency is 1. Invented coins, ids, amounts and dates.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, IsNull, type Repository } from 'typeorm';
import { EffectRuntime } from '../../src/common/effect/effect-runtime';
import { formatDay } from '../../src/contracts/money/day';
import * as entityIndex from '../../src/entities';
import {
  Category,
  CategoryType,
  CryptoPrice,
  CryptoWallet,
  CryptoWalletKind,
  Transaction,
  TransactionType,
  User,
  Workspace,
  WorkspaceCoin,
} from '../../src/entities';
import { CryptoCoinChoiceService } from '../../src/modules/crypto/crypto-coin-choice.service';
import { CryptoCoinsService } from '../../src/modules/crypto/crypto-coins.service';
import { CryptoHoldingsService } from '../../src/modules/crypto/crypto-holdings.service';
import { CryptoImportService } from '../../src/modules/crypto/crypto-import.service';
import { storedBalances } from '../../src/modules/crypto/crypto-import-rows';
import { CryptoPriceService } from '../../src/modules/crypto/crypto-price.service';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_crypto_no_lost_rows_${process.pid}`;

function scratchUrl(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

const ENTITIES = Object.values(entityIndex).filter(
  (value): value is Function => typeof value === 'function',
);

function loadMigrations(): Function[] {
  const modules = import.meta.glob<Record<string, unknown>>('../../src/migrations/*.ts', {
    eager: true,
  });
  return Object.keys(modules)
    .sort()
    .flatMap(file =>
      Object.values(modules[file]).filter(
        (value): value is Function => typeof value === 'function',
      ),
    );
}

const DAY_MS = 86_400_000;
const daysAgo = (days: number): string => formatDay(new Date(Date.now() - days * DAY_MS));

/** Invented USD prices by CoinGecko id. */
const USD: Record<string, number> = {
  ethereum: 2000,
  bitcoin: 60000,
  binancecoin: 600,
  'gel-coin-one': 2.5,
  'zzq-coin-one': 3,
  'zzq-coin-two': 4,
  'grm-renamed-coin': 1.5,
};
/** The invented top 250: one BNB, two coins calling themselves ZZQ, no TON. */
const TOP = [
  { id: 'binancecoin', symbol: 'bnb', name: 'BNB', market_cap_rank: 4, current_price: 600 },
  { id: 'zzq-coin-one', symbol: 'zzq', name: 'Zzq One', market_cap_rank: 120, current_price: 3 },
  { id: 'zzq-coin-two', symbol: 'zzq', name: 'Zzq Two', market_cap_rank: 200, current_price: 4 },
];
/** What the fuzzy search answers: TON gives only a coin that is not the one a TON holder owns. */
const SEARCH: Record<string, Array<{ id: string; symbol: string; name: string }>> = {
  TON: [{ id: 'tokamak-network', symbol: 'TON', name: 'Tokamak Network' }],
  GEL: [{ id: 'gel-coin-one', symbol: 'GEL', name: 'Gel Coin One' }],
};
const COINS: Record<string, { symbol: string; name: string }> = {
  'gel-coin-one': { symbol: 'gel', name: 'Gel Coin One' },
  'zzq-coin-one': { symbol: 'zzq', name: 'Zzq One' },
  'zzq-coin-two': { symbol: 'zzq', name: 'Zzq Two' },
  'tokamak-network': { symbol: 'ton', name: 'Tokamak Network' },
  // A coin the exchanges still call TON after the price source renamed it.
  'grm-renamed-coin': { symbol: 'grm', name: 'Grm (prev. Ton Coin)' },
};

const BINANCE_HEADER = 'User_ID,UTC_Time,Account,Operation,Coin,Change,Remark';
type Row = [day: string, operation: string, coin: string, change: number];
const binance = (...rows: Row[]) =>
  [
    BINANCE_HEADER,
    ...rows.map(([day, operation, coin, change]) =>
      ['100', `${day} 09:00:00`, 'Spot', operation, coin, change, ''].join(','),
    ),
  ].join('\n');

/** How the stubbed CoinGecko answers. After `historyBudget` day lookups it says 429. */
interface Gecko {
  historyBudget: number;
  rangeAnswers: boolean;
  topAnswers: boolean;
  calls: string[];
  /** Runs once, while the first price window is being fetched: what happens mid-import. */
  duringRange?: () => Promise<void>;
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const tooMany = () => new Response('{}', { status: 429, headers: { 'retry-after': '60' } });

function stubCoinGecko(gecko: Gecko): void {
  globalThis.fetch = (async (input: string | URL) => {
    const url = new URL(String(input));
    gecko.calls.push(url.pathname);
    const coin = /\/coins\/([^/]+)/.exec(url.pathname)?.[1] ?? '';
    if (url.pathname.endsWith('/market_chart/range')) {
      const during = gecko.duringRange;
      gecko.duringRange = undefined;
      await during?.();
      if (!gecko.rangeAnswers || USD[coin] === undefined) return tooMany();
      const prices: [number, number][] = [];
      const to = Number(url.searchParams.get('to')) * 1000;
      for (let t = Number(url.searchParams.get('from')) * 1000; t <= to; t += DAY_MS) {
        prices.push([t, USD[coin]]);
      }
      return json({ prices });
    }
    if (url.pathname.endsWith('/history')) {
      if (gecko.historyBudget <= 0) return tooMany();
      gecko.historyBudget -= 1;
      return json({ market_data: { current_price: { usd: USD[coin] } } });
    }
    if (url.pathname.endsWith('/coins/markets')) return gecko.topAnswers ? json(TOP) : tooMany();
    if (url.pathname.endsWith('/search')) {
      return json({ coins: SEARCH[url.searchParams.get('query') ?? ''] ?? [] });
    }
    if (url.pathname.endsWith('/simple/price')) {
      const ids = (url.searchParams.get('ids') ?? '').split(',');
      return json(Object.fromEntries(ids.filter(id => USD[id]).map(id => [id, { usd: USD[id] }])));
    }
    if (COINS[coin]) return json({ id: coin, ...COINS[coin] });
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
}

/** An in-memory stand-in for Redis. */
function memoryCache() {
  const store = new Map<string, unknown>();
  return {
    store,
    get: async (key: string) => store.get(key),
    set: async (key: string, value: unknown) => {
      store.set(key, value);
    },
  };
}

describe('exchange import loses no rows, and prices any coin (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let walletRepo: Repository<CryptoWallet>;
  let coinRepo: Repository<WorkspaceCoin>;
  let importer: CryptoImportService;
  let coins: CryptoCoinsService;
  let holdings: CryptoHoldingsService;
  let choice: CryptoCoinChoiceService;
  let cache: ReturnType<typeof memoryCache>;
  let gecko: Gecko;
  let rates: { getRateOrNull: ReturnType<typeof vi.fn> };
  const audit = { createEvent: vi.fn(async () => ({})) };
  const realFetch = globalThis.fetch;

  beforeAll(async () => {
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.query(`CREATE DATABASE ${SCRATCH_DB}`);
    await admin.end();

    dataSource = new DataSource({
      type: 'postgres',
      url: scratchUrl(SCRATCH_DB),
      entities: ENTITIES,
      migrations: loadMigrations(),
      synchronize: false,
      logging: false,
    });
    await dataSource.initialize();
    await dataSource.runMigrations();

    txRepo = dataSource.getRepository(Transaction);
    walletRepo = dataSource.getRepository(CryptoWallet);
    coinRepo = dataSource.getRepository(WorkspaceCoin);
  });

  beforeEach(async () => {
    gecko = { historyBudget: 1000, rangeAnswers: true, topAnswers: true, calls: [] };
    stubCoinGecko(gecko);
    // A price stored by one test must not answer for the next.
    await dataSource.query(`DELETE FROM crypto_prices`);
    await dataSource.query(`DELETE FROM exchange_rates`);
    // A fresh process: the price service's memory of refusals starts empty too.
    const effects = new EffectRuntime();
    const prices = new CryptoPriceService(dataSource.getRepository(CryptoPrice), effects);
    cache = memoryCache();
    coins = new CryptoCoinsService(coinRepo, cache as never, prices, effects);
    rates = { getRateOrNull: vi.fn(async () => 1) };
    const balance = { writePortfolioSnapshot: vi.fn().mockResolvedValue(undefined) };
    const workspaceRepo = dataSource.getRepository(Workspace);
    holdings = new CryptoHoldingsService(
      walletRepo,
      txRepo,
      workspaceRepo,
      prices,
      rates as never,
      coins,
    );
    importer = new CryptoImportService(
      walletRepo,
      txRepo,
      prices,
      rates as never,
      holdings,
      balance as never,
      coins,
      audit as never,
    );
    choice = new CryptoCoinChoiceService(coins, importer, balance as never, audit as never);
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  async function newWorkspace(): Promise<{ workspaceId: string; userId: string }> {
    const workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'No lost rows', currency: 'USD' })
    ).id;
    const users = dataSource.getRepository(User);
    const userId = (
      await users.save(
        users.create({
          email: `member-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
    return { workspaceId, userId };
  }

  const exchangeWallet = (workspaceId: string) =>
    walletRepo.findOneByOrFail({ workspaceId, kind: CryptoWalletKind.EXCHANGE });
  const held = async (workspaceId: string, asset: string) =>
    (await exchangeWallet(workspaceId)).balances.find(balance => balance.asset === asset)?.amount;
  const rowsOf = (workspaceId: string, asset: string) =>
    txRepo.find({ where: { workspaceId, cryptoAsset: asset }, order: { transactionDate: 'ASC' } });

  describe('findings 2–4: rows the import used to lose', () => {
    // Finding 2: a row no price was found for was not stored, so the next file forgot it.
    it('keeps a coin no price is known for when the next file comes in', async () => {
      const { workspaceId, userId } = await newWorkspace();
      await importer.importCsv(workspaceId, userId, binance([daysAgo(20), 'Deposit', 'ZZQ', 7]));
      expect(await held(workspaceId, 'ZZQ')).toBe('7');

      await importer.importCsv(workspaceId, userId, binance([daysAgo(10), 'Deposit', 'ETH', 1]));

      expect(await held(workspaceId, 'ETH')).toBe('1');
      expect(await held(workspaceId, 'ZZQ')).toBe('7');
    });

    // Finding 3: a known coin on a day older than the free tier serves was dropped.
    it('stores a BTC row older than a year without an amount, as the chain sync does', async () => {
      const { workspaceId, userId } = await newWorkspace();

      await importer.importCsv(workspaceId, userId, binance([daysAgo(400), 'Deposit', 'BTC', 0.5]));

      const rows = await rowsOf(workspaceId, 'BTC');
      expect(rows).toHaveLength(1);
      expect(rows[0].amount).toBeNull();
      expect(Number(rows[0].cryptoAmount)).toBe(0.5);
      expect(await held(workspaceId, 'BTC')).toBe('0.5');
    });

    // Finding 4: one history request per date, and the free tier stops answering after a few.
    it('prices every row of a file with more dates than the free tier answers one by one', async () => {
      const { workspaceId, userId } = await newWorkspace();
      gecko.historyBudget = 3;
      const days = [80, 70, 60, 50, 40, 30, 20, 10].map(daysAgo);

      const result = await importer.importCsv(
        workspaceId,
        userId,
        binance(...days.map((day): Row => [day, 'Buy', 'ETH', 0.1])),
      );

      expect(result.imported).toBe(8);
      const rows = await rowsOf(workspaceId, 'ETH');
      expect(rows.map(row => Number(row.amount))).toEqual(Array(8).fill(0.1 * USD.ethereum));
      expect(gecko.calls.filter(path => path.endsWith('/market_chart/range'))).toHaveLength(1);
    });
  });

  it('prices a Binance BNB row from the one BNB in the top 250, and keeps that coin', async () => {
    const { workspaceId, userId } = await newWorkspace();

    const result = await importer.importCsv(
      workspaceId,
      userId,
      binance([daysAgo(30), 'Buy', 'BNB', 2]),
    );

    expect(result).toMatchObject({ imported: 1 });
    expect(result.unknownCoins).toBeUndefined();
    const [row] = await rowsOf(workspaceId, 'BNB');
    expect(Number(row.amount)).toBe(2 * USD.binancecoin);
    // Saved: the coin stays the one its rows were booked at, whatever the top 250 does next.
    expect(await coinRepo.findOneBy({ workspaceId, ticker: 'BNB' })).toMatchObject({
      coingeckoId: 'binancecoin',
    });
  });

  it('names the coins it matched by itself, once: a wrong match is seen before more is booked', async () => {
    const { workspaceId, userId } = await newWorkspace();
    const file = binance([daysAgo(30), 'Buy', 'BNB', 2], [daysAgo(30), 'Deposit', 'TON', 9]);

    const first = await importer.importCsv(workspaceId, userId, file);
    expect(first.matchedCoins).toEqual([
      { ticker: 'BNB', coingeckoId: 'binancecoin', name: 'BNB' },
    ]);
    expect(first.unknownCoins).toEqual(['TON']);

    // The match is the workspace's coin now: a later file does not name it again.
    const second = await importer.importCsv(
      workspaceId,
      userId,
      binance([daysAgo(20), 'Buy', 'BNB', 1]),
    );
    expect(second.matchedCoins).toBeUndefined();
  });

  it('names what waits for CoinGecko when the top 250 is refused: the import is not whole', async () => {
    const { workspaceId, userId } = await newWorkspace();
    gecko.topAnswers = false;

    const result = await importer.importCsv(
      workspaceId,
      userId,
      binance([daysAgo(30), 'Buy', 'BNB', 2], [daysAgo(30), 'Deposit', 'TON', 9]),
    );

    // TON waits for the person, BNB only for CoinGecko: the retry books it by itself.
    expect(result).toMatchObject({ imported: 0, unknownCoins: ['TON'], pendingCoins: ['BNB'] });
    expect(result.matchedCoins).toBeUndefined();
  });

  it('tells the page which unpriced coins need a choice, and the id each priced one has', async () => {
    const { workspaceId, userId } = await newWorkspace();
    await importer.importCsv(
      workspaceId,
      userId,
      binance([daysAgo(30), 'Buy', 'BNB', 2], [daysAgo(30), 'Deposit', 'TON', 9]),
    );

    const result = await holdings.getHoldings(workspaceId, 'USD');

    expect(result.holdings.find(holding => holding.asset === 'BNB')?.coinId).toBe('binancecoin');
    expect(result.unpriced).toEqual([{ asset: 'TON', amount: '9', needsCoin: true }]);
  });

  it('asks rather than guesses for a ticker the top 250 has twice or not at all (TON)', async () => {
    const { workspaceId, userId } = await newWorkspace();

    const result = await importer.importCsv(
      workspaceId,
      userId,
      binance([daysAgo(30), 'Deposit', 'ZZQ', 5], [daysAgo(30), 'Deposit', 'TON', 9]),
    );

    expect(result).toMatchObject({ imported: 0, skipped: 2, unknownCoins: ['TON', 'ZZQ'] });
    expect(await coinRepo.findBy({ workspaceId })).toEqual([]);
    expect(await held(workspaceId, 'TON')).toBe('9');
    const waiting = (await exchangeWallet(workspaceId)).awaitingCoin ?? [];
    expect(waiting.map(row => [row.asset, row.coinId])).toEqual([
      ['ZZQ', undefined],
      ['TON', undefined],
    ]);
  });

  it('writes no row twice when the same file comes again, under the key it always had', async () => {
    const { workspaceId, userId } = await newWorkspace();
    const file = binance([daysAgo(40), 'Buy', 'ETH', 0.1], [daysAgo(30), 'Deposit', 'BTC', 0.2]);

    await expect(importer.importCsv(workspaceId, userId, file)).resolves.toMatchObject({
      imported: 2,
    });
    await expect(importer.importCsv(workspaceId, userId, file)).resolves.toMatchObject({
      imported: 0,
      skipped: 2,
    });
    expect(await txRepo.countBy({ workspaceId })).toBe(2);
  });

  it('keeps the idempotency key a file imported before this change was stored under', async () => {
    const { workspaceId, userId } = await newWorkspace();
    // Computed on main before the change for the Binance row `2026-03-02|Buy|ETH|0.1`.
    const before = 'csv:binance:6731a82db3c3da7d770ae78aa3c1e0b93d081337';

    await importer.importCsv(workspaceId, userId, binance(['2026-03-02', 'Buy', 'ETH', 0.1]));

    const [row] = await rowsOf(workspaceId, 'ETH');
    expect(row.cryptoTxHash).toBe(before);
  });

  it('books no Simple Earn row twice that an earlier import stored as earnings (#1928)', async () => {
    const { workspaceId, userId } = await newWorkspace();
    const file = binance(
      [daysAgo(40), 'Buy', 'ETH', 1],
      [daysAgo(30), 'Simple Earn Locked Subscription', 'ETH', -0.4],
    );
    await importer.importCsv(workspaceId, userId, file);
    // How the import stored the subscription before it was read as a move.
    await txRepo.update(
      { workspaceId, paymentPurpose: 'Simple Earn Locked Subscription' },
      { cryptoLeg: 'value', transferPairId: null, transferPairSource: null, transferPairKind: null },
    );

    await expect(importer.importCsv(workspaceId, userId, file)).resolves.toMatchObject({
      imported: 0,
      skipped: 2,
    });
    expect(await txRepo.countBy({ workspaceId })).toBe(2);
    expect(await held(workspaceId, 'ETH')).toBe('1');
  });

  describe('a Simple Earn row an earlier import left waiting as earnings (#1928)', () => {
    // Coins still in Simple Earn stay in the balance (see isSimpleEarn).
    const SUBSCRIPTION = 'Simple Earn Locked Subscription';
    /** How the import kept a waiting subscription before it was read as a move. */
    const asEarlierImport = <T extends { ref: string; entry?: { description: string } }>(
      rows: T[],
      operation = SUBSCRIPTION,
    ) =>
      rows.map(row =>
        row.entry?.description === operation
          ? { ...row, ref: row.ref.replace('|move|', '|value|'), side: row.ref.split('|').at(-1), entry: { ...row.entry, kind: 'earn' } }
          : row,
      );
    /** Stored rows plus the rows still waiting: what the next import writes as the balance. */
    const counted = async (workspaceId: string, asset: string) => {
      const wallet = await exchangeWallet(workspaceId);
      const waiting = [
        ...(wallet.awaitingRate ?? []).flatMap(row => row.entry ?? []),
        ...(wallet.awaitingCoin ?? []).map(row => row.entry),
      ];
      return (await storedBalances(txRepo, wallet, waiting)).find(row => row.asset === asset)?.amount;
    };
    const subscriptions = async (workspaceId: string, asset: string) =>
      (await rowsOf(workspaceId, asset))
        .filter(row => row.paymentPurpose === SUBSCRIPTION)
        .map(row => row.cryptoLeg);

    it('counts a subscription waiting for its coin once, before and after the coin is chosen', async () => {
      const { workspaceId, userId } = await newWorkspace();
      const file = binance([daysAgo(40), 'Deposit', 'TON', 10], [daysAgo(30), SUBSCRIPTION, 'TON', -4]);
      await importer.importCsv(workspaceId, userId, file);
      const wallet = await exchangeWallet(workspaceId);
      await walletRepo.update(wallet.id, { awaitingCoin: asEarlierImport(wallet.awaitingCoin ?? []) as never });

      await importer.importCsv(workspaceId, userId, file);
      expect(await held(workspaceId, 'TON')).toBe('10');
      expect(await counted(workspaceId, 'TON')).toBe('10');

      await choice.choose(workspaceId, userId, 'TON', 'grm-renamed-coin', true);
      expect((await exchangeWallet(workspaceId)).awaitingCoin).toBeNull();
      expect(await counted(workspaceId, 'TON')).toBe('10');
      expect(await subscriptions(workspaceId, 'TON')).toEqual(['move']);

      await importer.importCsv(workspaceId, userId, file);
      expect(await held(workspaceId, 'TON')).toBe('10');
      expect(await txRepo.countBy({ workspaceId })).toBe(2);
    });

    it('counts a subscription waiting for a rate once, before and after the rate comes', async () => {
      const { workspaceId, userId } = await newWorkspace();
      rates.getRateOrNull.mockResolvedValue(null);
      const file = binance([daysAgo(40), 'Buy', 'ETH', 1], [daysAgo(30), SUBSCRIPTION, 'ETH', -0.4]);
      await importer.importCsv(workspaceId, userId, file);
      const wallet = await exchangeWallet(workspaceId);
      await walletRepo.update(wallet.id, { awaitingRate: asEarlierImport(wallet.awaitingRate ?? []) as never });

      await importer.importCsv(workspaceId, userId, file);
      expect(await held(workspaceId, 'ETH')).toBe('1');

      rates.getRateOrNull.mockResolvedValue(1);
      await importer.retryAwaiting(await exchangeWallet(workspaceId));
      expect((await exchangeWallet(workspaceId)).awaitingRate).toBeNull();
      expect(await counted(workspaceId, 'ETH')).toBe('1');
      expect(await subscriptions(workspaceId, 'ETH')).toEqual(['move']);

      await importer.importCsv(workspaceId, userId, file);
      expect(await held(workspaceId, 'ETH')).toBe('1');
      expect(await txRepo.countBy({ workspaceId })).toBe(2);
    });

    it.each([
      ['a subscription', SUBSCRIPTION, 1, -0.4, '1'],
      // No subscription in the file: the redemption is the only record of those coins.
      ['a redemption', 'Simple Earn Flexible Redemption', 1, 0.4, '1.4'],
    ])('drops the waiting copy of %s the file now books at once', async (_, operation, bought, change, left) => {
      const { workspaceId, userId } = await newWorkspace();
      rates.getRateOrNull.mockResolvedValue(null);
      const file = binance([daysAgo(40), 'Buy', 'ETH', bought], [daysAgo(30), operation, 'ETH', change]);
      await importer.importCsv(workspaceId, userId, file);
      const wallet = await exchangeWallet(workspaceId);
      await walletRepo.update(wallet.id, {
        awaitingRate: asEarlierImport(wallet.awaitingRate ?? [], operation) as never,
      });

      // The rate is back before the hourly retry: the move is stored, never added to the waiting.
      rates.getRateOrNull.mockResolvedValue(1);
      await importer.importCsv(workspaceId, userId, file);
      expect(await held(workspaceId, 'ETH')).toBe(left);
      expect((await exchangeWallet(workspaceId)).awaitingRate).toBeNull();

      await importer.retryAwaiting(await exchangeWallet(workspaceId));
      expect(await counted(workspaceId, 'ETH')).toBe(left);
      expect(await txRepo.countBy({ workspaceId })).toBe(2);
    });

    it('keeps the interest of the same coin waiting when a subscription is booked', async () => {
      const { workspaceId, userId } = await newWorkspace();
      rates.getRateOrNull.mockResolvedValue(null);
      const interest = binance([daysAgo(30), 'Simple Earn Flexible Interest', 'ETH', 0.1]);
      await importer.importCsv(workspaceId, userId, interest);

      rates.getRateOrNull.mockResolvedValue(1);
      await importer.importCsv(
        workspaceId,
        userId,
        binance([daysAgo(40), 'Buy', 'ETH', 1], [daysAgo(30), SUBSCRIPTION, 'ETH', -0.4]),
      );
      expect((await exchangeWallet(workspaceId)).awaitingRate).toHaveLength(1);
      expect(await held(workspaceId, 'ETH')).toBe('1.1');
    });

    it('lets no move wait beside the earnings row an earlier import stored for it', async () => {
      const { workspaceId, userId } = await newWorkspace();
      const file = binance([daysAgo(40), 'Buy', 'ETH', 1], [daysAgo(30), SUBSCRIPTION, 'ETH', -0.4]);
      await importer.importCsv(workspaceId, userId, file);
      await txRepo.update(
        { workspaceId, paymentPurpose: SUBSCRIPTION },
        { cryptoLeg: 'value', transferPairId: null, transferPairSource: null, transferPairKind: null },
      );
      rates.getRateOrNull.mockResolvedValue(null);

      await importer.importCsv(workspaceId, userId, file);

      expect((await exchangeWallet(workspaceId)).awaitingRate).toBeNull();
      expect(await held(workspaceId, 'ETH')).toBe('1');
    });
  });

  // A guard, not a reproduced bug: on main no listed coin's ticker was a currency code.
  it('prices a coin called GEL as the coin, and leaves the lari rate alone', async () => {
    const { workspaceId, userId } = await newWorkspace();
    await dataSource.query(
      `INSERT INTO exchange_rates (base_currency, target_currency, rate, rate_date, source)
       VALUES ('GEL', 'USD', 0.37, $1, 'currency-api')`,
      [daysAgo(30)],
    );
    await coinRepo.save({ workspaceId, ticker: 'GEL', coingeckoId: 'gel-coin-one', name: 'Gel' });

    await importer.importCsv(workspaceId, userId, binance([daysAgo(30), 'Deposit', 'GEL', 10]));

    const [row] = await rowsOf(workspaceId, 'GEL');
    expect(Number(row.amount)).toBe(10 * USD['gel-coin-one']);
    const fiat = await dataSource.query(
      `SELECT rate::float AS rate, source FROM exchange_rates WHERE base_currency = 'GEL'`,
    );
    expect(fiat).toEqual([{ rate: 0.37, source: 'currency-api' }]);
    const stored = await dataSource.query(`SELECT DISTINCT coingecko_id FROM crypto_prices`);
    expect(stored).toEqual([{ coingecko_id: 'gel-coin-one' }]);
  });

  it('keeps a row CoinGecko refused (429) and books it once the price comes', async () => {
    const { workspaceId, userId } = await newWorkspace();
    gecko.rangeAnswers = false;
    gecko.historyBudget = 0;

    const result = await importer.importCsv(
      workspaceId,
      userId,
      binance([daysAgo(30), 'Buy', 'ETH', 0.3], [daysAgo(20), 'Buy', 'ETH', 0.2]),
    );

    expect(result).toMatchObject({ imported: 0, skipped: 2 });
    expect(result.unknownCoins).toBeUndefined();
    expect(await held(workspaceId, 'ETH')).toBe('0.5');
    const waiting = (await exchangeWallet(workspaceId)).awaitingCoin ?? [];
    expect(waiting.map(row => row.coinId)).toEqual(['ethereum', 'ethereum']);
    // Asked for the window once, then left alone for the rest of the file.
    expect(gecko.calls.filter(path => path.includes('/coins/ethereum'))).toHaveLength(1);

    gecko.rangeAnswers = true;
    await expect(importer.retryAwaiting(await exchangeWallet(workspaceId))).resolves.toBe(2);

    expect((await rowsOf(workspaceId, 'ETH')).map(row => Number(row.amount))).toEqual([600, 400]);
    expect((await exchangeWallet(workspaceId)).awaitingCoin).toBeNull();
    expect(await held(workspaceId, 'ETH')).toBe('0.5');
  });

  it('leaves the realised gain unknown while a sale waits for its price', async () => {
    const { workspaceId, userId } = await newWorkspace();
    await choice.choose(workspaceId, userId, 'ZZQ', 'zzq-coin-one');
    await importer.importCsv(workspaceId, userId, binance([daysAgo(30), 'Deposit', 'ZZQ', 5]));
    // What a later file leaves when CoinGecko refuses the sale's day: the sale waits, nothing is held.
    const day = daysAgo(10);
    const sale = { reference: 'sale', date: day, asset: 'ZZQ', amount: -5, kind: 'trade' as const, description: '' };
    await walletRepo.update((await exchangeWallet(workspaceId)).id, {
      balances: [],
      awaitingCoin: [
        { ref: 'sale|ZZQ|value|expense', asset: 'ZZQ', day, side: 'expense', coinId: 'zzq-coin-one', entry: sale },
      ],
    });

    const result = await holdings.getHoldings(workspaceId, 'USD');

    expect(result.holdings).toEqual([]);
    expect(result.realizedClosed).toBeNull();
  });

  describe('a coin the user picks', () => {
    it('books the rows that waited for it and counts it in the portfolio', async () => {
      const { workspaceId, userId } = await newWorkspace();
      await importer.importCsv(workspaceId, userId, binance([daysAgo(30), 'Deposit', 'ZZQ', 5]));

      const chosen = await choice.choose(workspaceId, userId, 'zzq', 'zzq-coin-two');

      expect(chosen).toEqual({ ticker: 'ZZQ', coingeckoId: 'zzq-coin-two', name: 'Zzq Two', booked: 1 });
      const [row] = await rowsOf(workspaceId, 'ZZQ');
      expect(Number(row.amount)).toBe(5 * USD['zzq-coin-two']);
      const { holdings: held } = await holdings.getHoldings(workspaceId, 'USD');
      expect(held.find(holding => holding.asset === 'ZZQ')).toMatchObject({ value: 20 });
      expect(audit.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId, entityId: workspaceId }),
      );
    });

    it('is never seen or used by another workspace', async () => {
      const a = await newWorkspace();
      const b = await newWorkspace();
      await choice.choose(a.workspaceId, a.userId, 'ZZQ', 'zzq-coin-one');

      await importer.importCsv(b.workspaceId, b.userId, binance([daysAgo(30), 'Deposit', 'ZZQ', 5]));

      expect(await rowsOf(b.workspaceId, 'ZZQ')).toEqual([]);
      expect((await coins.search(b.workspaceId, 'ZZQ')).chosen).toBeNull();
      expect((await coins.search(a.workspaceId, 'ZZQ')).chosen).toEqual({
        id: 'zzq-coin-one',
        name: 'Zzq One',
      });
    });

    it('refuses a built-in ticker and a coin that carries another ticker', async () => {
      const { workspaceId, userId } = await newWorkspace();

      await expect(choice.choose(workspaceId, userId, 'ETH', 'zzq-coin-one')).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'CRYPTO_COIN_BUILT_IN' }),
      });
      await expect(choice.choose(workspaceId, userId, 'GEL', 'zzq-coin-one')).rejects.toMatchObject({
        status: 400,
        response: expect.objectContaining({ code: 'CRYPTO_COIN_TICKER_MISMATCH' }),
      });
      expect(await coinRepo.findBy({ workspaceId })).toEqual([]);
    });

    it('takes a renamed coin for a ticker only when the person confirms the symbols differ', async () => {
      const { workspaceId, userId } = await newWorkspace();
      await importer.importCsv(workspaceId, userId, binance([daysAgo(30), 'Deposit', 'TON', 40]));
      const refused = {
        status: 400,
        response: expect.objectContaining({
          code: 'CRYPTO_COIN_TICKER_MISMATCH',
          params: { name: 'Grm (prev. Ton Coin)', symbol: 'GRM' },
        }),
      };

      await expect(choice.choose(workspaceId, userId, 'TON', 'grm-renamed-coin')).rejects.toMatchObject(
        refused,
      );
      await expect(
        choice.choose(workspaceId, userId, 'TON', 'grm-renamed-coin', false),
      ).rejects.toMatchObject(refused);
      expect(await rowsOf(workspaceId, 'TON')).toEqual([]);

      const chosen = await choice.choose(workspaceId, userId, 'TON', 'grm-renamed-coin', true);

      expect(chosen).toMatchObject({ ticker: 'TON', coingeckoId: 'grm-renamed-coin', booked: 1 });
      const [row] = await rowsOf(workspaceId, 'TON');
      expect(Number(row.amount)).toBe(40 * USD['grm-renamed-coin']);
      expect(audit.createEvent).toHaveBeenLastCalledWith(
        expect.objectContaining({
          diff: {
            before: { cryptoCoin: null },
            after: {
              cryptoCoin: {
                ticker: 'TON',
                coingeckoId: 'grm-renamed-coin',
                name: 'Grm (prev. Ton Coin)',
                symbol: 'GRM',
                symbolDiffers: true,
              },
            },
          },
        }),
      );
    });

    it('lets the confirmation past the symbol check and nothing else', async () => {
      const { workspaceId, userId } = await newWorkspace();
      const confirmed = (ticker: string, id: string) =>
        choice.choose(workspaceId, userId, ticker, id, true);

      await expect(confirmed('ETH', 'grm-renamed-coin')).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'CRYPTO_COIN_BUILT_IN' }),
      });
      await expect(confirmed('TON', 'no-such-coin')).rejects.toMatchObject({
        status: 400,
        response: expect.objectContaining({ code: 'CRYPTO_COIN_NOT_FOUND' }),
      });
      await choice.choose(workspaceId, userId, 'ZZQ', 'zzq-coin-one');
      await importer.importCsv(workspaceId, userId, binance([daysAgo(30), 'Deposit', 'ZZQ', 5]));
      await expect(confirmed('ZZQ', 'grm-renamed-coin')).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'CRYPTO_COIN_IN_USE' }),
      });
    });

    it('is not booked at the old coin when it is swapped while an import is pricing', async () => {
      const { workspaceId, userId } = await newWorkspace();
      await choice.choose(workspaceId, userId, 'ZZQ', 'zzq-coin-one');
      gecko.duringRange = async () => {
        await choice.choose(workspaceId, userId, 'ZZQ', 'zzq-coin-two');
      };

      const result = await importer.importCsv(
        workspaceId,
        userId,
        binance([daysAgo(30), 'Deposit', 'ZZQ', 5]),
      );

      expect(result.imported).toBe(0);
      expect(await rowsOf(workspaceId, 'ZZQ')).toEqual([]);
      expect(await held(workspaceId, 'ZZQ')).toBe('5');
      await expect(importer.retryAwaiting(await exchangeWallet(workspaceId))).resolves.toBe(1);
      const [row] = await rowsOf(workspaceId, 'ZZQ');
      expect(Number(row.amount)).toBe(5 * USD['zzq-coin-two']);
    });

    it('cannot be swapped while stored rows use it, even with nothing left on balance', async () => {
      const { workspaceId, userId } = await newWorkspace();
      await choice.choose(workspaceId, userId, 'ZZQ', 'zzq-coin-one');
      await importer.importCsv(
        workspaceId,
        userId,
        binance([daysAgo(30), 'Deposit', 'ZZQ', 5], [daysAgo(20), 'Withdraw', 'ZZQ', -5]),
      );
      expect(await rowsOf(workspaceId, 'ZZQ')).toHaveLength(2);

      await expect(choice.choose(workspaceId, userId, 'ZZQ', 'zzq-coin-two')).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'CRYPTO_COIN_IN_USE' }),
      });
    });

    it('can be swapped while only rows waiting for a coin use the ticker', async () => {
      const { workspaceId, userId } = await newWorkspace();
      gecko.topAnswers = false;
      await importer.importCsv(workspaceId, userId, binance([daysAgo(30), 'Deposit', 'TON', 9]));
      // A coin saved some other way, with the ticker's rows still waiting for one.
      await coinRepo.save({ workspaceId, ticker: 'TON', coingeckoId: 'zzq-coin-one', name: 'x' });

      await expect(
        choice.choose(workspaceId, userId, 'TON', 'tokamak-network'),
      ).resolves.toMatchObject({ coingeckoId: 'tokamak-network' });
    });

    it('cannot be swapped while rows are booked at it, until the exchange account is gone', async () => {
      const { workspaceId, userId } = await newWorkspace();
      await choice.choose(workspaceId, userId, 'ZZQ', 'zzq-coin-one');
      await importer.importCsv(workspaceId, userId, binance([daysAgo(30), 'Deposit', 'ZZQ', 5]));

      await expect(choice.choose(workspaceId, userId, 'ZZQ', 'zzq-coin-two')).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'CRYPTO_COIN_IN_USE' }),
      });
      expect(await coinRepo.findOneBy({ workspaceId, ticker: 'ZZQ' })).toMatchObject({
        coingeckoId: 'zzq-coin-one',
      });

      // Deleting the account and its rows is how a wrong coin is put right.
      await txRepo.delete({ workspaceId });
      await walletRepo.delete({ workspaceId });
      await expect(
        choice.choose(workspaceId, userId, 'ZZQ', 'zzq-coin-two'),
      ).resolves.toMatchObject({ coingeckoId: 'zzq-coin-two' });
    });
  });

  it('never values a chain balance by a coin the workspace chose for its ticker', async () => {
    const { workspaceId, userId } = await newWorkspace();
    await choice.choose(workspaceId, userId, 'ZZQ', 'zzq-coin-one');
    await walletRepo.save(
      walletRepo.create({
        workspaceId,
        address: '0x1111111111111111111111111111111111111111',
        chainId: 1,
        label: 'Mine',
        balances: [{ asset: 'ZZQ', amount: '1000' }],
      }),
    );

    const result = await holdings.getHoldings(workspaceId, 'USD');

    expect(result.holdings.find(holding => holding.asset === 'ZZQ')).toBeUndefined();
    expect(result.unpriced.find(holding => holding.asset === 'ZZQ')).toBeUndefined();
  });

  it('saves a top-250 match only on a write, never on a page that reads', async () => {
    const { workspaceId } = await newWorkspace();
    await walletRepo.save(
      walletRepo.create({
        workspaceId,
        address: null,
        kind: CryptoWalletKind.MANUAL,
        chainId: 0,
        label: 'Cold storage',
        balances: [{ asset: 'BNB', amount: '1' }],
      }),
    );

    const read = await holdings.getHoldings(workspaceId, 'USD');
    expect(read.holdings.find(holding => holding.asset === 'BNB')).toMatchObject({ value: 600 });
    expect(await coinRepo.findBy({ workspaceId })).toEqual([]);

    await holdings.portfolioValue(workspaceId);
    expect(await coinRepo.findBy({ workspaceId })).toMatchObject([{ ticker: 'BNB' }]);
  });

  describe('staking income: coins in Earn are moves, rewards are rewards', () => {
    const KRAKEN_HEADER =
      '"txid","refid","time","type","subtype","aclass","asset","amount","fee","balance"';
    type KrakenRow = [day: string, type: string, subtype: string, asset: string, amount: number];
    const kraken = (...rows: KrakenRow[]) =>
      [
        KRAKEN_HEADER,
        ...rows.map(([day, type, subtype, asset, amount], index) =>
          [`TX-${index}`, `REF-${index}`, `${day} 09:00:00`, type, subtype, 'currency', asset]
            .concat([String(amount), '0', ''])
            .join(','),
        ),
      ].join('\n');
    const earnFile = () =>
      kraken(
        [daysAgo(60), 'deposit', '', 'XETH', 1],
        [daysAgo(50), 'earn', 'autoallocation', 'XETH', -1],
        [daysAgo(50), 'earn', 'autoallocation', 'XETH', 1],
        [daysAgo(40), 'earn', 'reward', 'XETH', 0.1],
        [daysAgo(30), 'earn', 'deallocation', 'XETH', -1.1],
        [daysAgo(30), 'earn', 'deallocation', 'XETH', 1.1],
      );
    /** Rows that count as income or spending once ticked: neither paired nor left out. */
    const openRows = (workspaceId: string) =>
      txRepo.find({ where: { workspaceId, transferPairId: IsNull() }, order: { documentNumber: 'ASC' } });
    /** How the import stored Kraken's Earn rows before it read the subtype. */
    const asBefore = (workspaceId: string) =>
      dataSource.query(
        `UPDATE transactions SET crypto_leg = 'value', transfer_pair_id = NULL,
                transfer_pair_source = NULL, transfer_pair_kind = NULL, crypto_reward = false,
                payment_purpose = 'earn'
          WHERE workspace_id = $1 AND payment_purpose LIKE 'earn %'`,
        [workspaceId],
      );

    it('reads the Kraken subtype: into Earn and back is a move, only the reward is earned', async () => {
      const { workspaceId, userId } = await newWorkspace();

      await importer.importCsv(workspaceId, userId, earnFile());

      const open = await openRows(workspaceId);
      expect(open.map(row => [row.paymentPurpose, row.cryptoReward])).toEqual([
        ['earn reward', true],
      ]);
      expect(await txRepo.countBy({ workspaceId, cryptoReward: true })).toBe(1);
      expect(await held(workspaceId, 'ETH')).toBe('1.1');
    });

    it.each([
      ['ETH', 'XETH', 'ETH2.S'],
      ['DOT', 'DOT', 'DOT28.S'],
      ['SOL', 'SOL', 'SOL03.S'],
    ])('keeps %s held in staking as %s: the coin does not leave the balance', async (ticker, spot, staked) => {
      const { workspaceId, userId } = await newWorkspace();

      await importer.importCsv(
        workspaceId,
        userId,
        kraken(
          [daysAgo(60), 'deposit', '', spot, 2],
          [daysAgo(50), 'transfer', 'spottostaking', spot, -2],
          [daysAgo(50), 'transfer', 'stakingfromspot', staked, 2],
        ),
      );

      expect((await exchangeWallet(workspaceId)).balances).toEqual([{ asset: ticker, amount: '2' }]);
    });

    // A Binance export of the Spot account states only the Spot side of a subscription.
    it('keeps a coin held in Binance Simple Earn when the file shows one side only', async () => {
      const { workspaceId, userId } = await newWorkspace();
      const bought: [string, string, string, number] = [daysAgo(60), 'Buy', 'ETH', 1];
      const into: [string, string, string, number] = [daysAgo(50), 'Simple Earn Flexible Subscription', 'ETH', -1];
      const interest: [string, string, string, number] = [daysAgo(40), 'Simple Earn Flexible Interest', 'ETH', 0.1];

      await importer.importCsv(workspaceId, userId, binance(bought, into, interest));
      expect(await held(workspaceId, 'ETH')).toBe('1.1');

      const back: [string, string, string, number] = [daysAgo(30), 'Simple Earn Flexible Redemption', 'ETH', 1];
      await importer.importCsv(workspaceId, userId, binance(bought, into, interest, back));
      expect(await held(workspaceId, 'ETH')).toBe('1.1');
      expect((await openRows(workspaceId)).map(row => row.paymentPurpose)).toEqual([
        'Simple Earn Flexible Interest',
      ]);
      expect(await txRepo.countBy({ workspaceId, cryptoReward: true })).toBe(1);
    });

    it('keeps coins redeemed from Simple Earn when no subscription is in any file', async () => {
      const { workspaceId, userId } = await newWorkspace();
      const back = binance([daysAgo(30), 'Simple Earn Flexible Redemption', 'ETH', 1]);

      await importer.importCsv(workspaceId, userId, back);
      await importer.importCsv(workspaceId, userId, binance([daysAgo(20), 'Deposit', 'BNB', 1]));

      expect(await held(workspaceId, 'ETH')).toBe('1');
    });

    // Some files list both sides of a move: the Spot row and the Earn row with the opposite sign.
    it('counts a two-sided redemption with no subscription once', async () => {
      const { workspaceId, userId } = await newWorkspace();

      await importer.importCsv(
        workspaceId,
        userId,
        binance(
          [daysAgo(30), 'Simple Earn Flexible Redemption', 'ETH', -1],
          [daysAgo(30), 'Simple Earn Flexible Redemption', 'ETH', 1],
        ),
      );

      expect(await held(workspaceId, 'ETH')).toBe('1');
    });

    it('adds no coins for a two-sided subscription, interest and redemption', async () => {
      const { workspaceId, userId } = await newWorkspace();

      await importer.importCsv(
        workspaceId,
        userId,
        binance(
          [daysAgo(60), 'Buy', 'ETH', 1],
          [daysAgo(50), 'Simple Earn Flexible Subscription', 'ETH', -1],
          [daysAgo(50), 'Simple Earn Flexible Subscription', 'ETH', 1],
          [daysAgo(40), 'Simple Earn Flexible Interest', 'ETH', 0.1],
          [daysAgo(30), 'Simple Earn Flexible Redemption', 'ETH', -1.1],
          [daysAgo(30), 'Simple Earn Flexible Redemption', 'ETH', 1.1],
        ),
      );

      expect(await held(workspaceId, 'ETH')).toBe('1.1');
    });

    it('adds only what a redemption returns beyond the subscriptions and rewards seen', async () => {
      const { workspaceId, userId } = await newWorkspace();

      await importer.importCsv(
        workspaceId,
        userId,
        binance(
          [daysAgo(60), 'Buy', 'ETH', 2],
          [daysAgo(50), 'Simple Earn Locked Subscription', 'ETH', -2],
          [daysAgo(40), 'Simple Earn Locked Rewards', 'ETH', 0.1],
          // 2 put in, 0.1 rewarded, 0.3 more than the files show: interest paid on redemption.
          [daysAgo(30), 'Simple Earn Locked Redemption', 'ETH', 2.4],
        ),
      );

      expect(await held(workspaceId, 'ETH')).toBe('2.4');
    });

    // Binance renamed Savings to Simple Earn: one side under the old name, a trade, one under the new.
    it('keeps coins taken out of Simple Earn that went in as a Savings purchase', async () => {
      const { workspaceId, userId } = await newWorkspace();

      await importer.importCsv(
        workspaceId,
        userId,
        binance(
          [daysAgo(60), 'Buy', 'ETH', 1],
          [daysAgo(50), 'Savings purchase', 'ETH', -1],
          [daysAgo(30), 'Simple Earn Flexible Redemption', 'ETH', 1],
        ),
      );

      expect(await held(workspaceId, 'ETH')).toBe('1');
    });

    // Until its file is read again the row is still a disposal for the cost basis, so it stays
    // out of the balance too.
    it('counts a subscription stored as earnings until its file is imported again', async () => {
      const { workspaceId, userId } = await newWorkspace();
      const old = binance(
        [daysAgo(40), 'Buy', 'ETH', 1],
        [daysAgo(30), 'Simple Earn Locked Subscription', 'ETH', -0.4],
      );
      await importer.importCsv(workspaceId, userId, old);
      await txRepo.update(
        { workspaceId, paymentPurpose: 'Simple Earn Locked Subscription' },
        { cryptoLeg: 'value', transferPairId: null, transferPairSource: null, transferPairKind: null },
      );

      await importer.importCsv(workspaceId, userId, binance([daysAgo(20), 'Buy', 'ETH', 0.5]));
      expect(await held(workspaceId, 'ETH')).toBe('1.1');

      await importer.importCsv(workspaceId, userId, old);
      expect(await held(workspaceId, 'ETH')).toBe('1.5');
    });

    it('takes the reward mark off a row that turns out to be a move, and records the change', async () => {
      const { workspaceId, userId } = await newWorkspace();
      const file = kraken([daysAgo(50), 'staking', 'stakingfromspot', 'XETH', 2]);
      await importer.importCsv(workspaceId, userId, file);
      await txRepo.update(
        { workspaceId },
        { cryptoLeg: 'value', cryptoReward: true, transferPairId: null, transferPairKind: null },
      );
      audit.createEvent.mockClear();

      await importer.importCsv(workspaceId, userId, file);

      expect(await txRepo.findOneByOrFail({ workspaceId })).toMatchObject({
        cryptoLeg: 'move',
        cryptoReward: false,
      });
      expect(audit.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId, actorId: userId, meta: { correctedRows: 1 } }),
      );
    });

    it('books an airdrop and a bare distribution as before, without counting them as rewards', async () => {
      const { workspaceId, userId } = await newWorkspace();

      await importer.importCsv(
        workspaceId,
        userId,
        binance(
          [daysAgo(30), 'Distribution', 'ETH', 0.1],
          [daysAgo(29), 'Airdrop Assets', 'ETH', 0.2],
          [daysAgo(28), 'Launchpool Airdrop - System Distribution', 'ETH', 0.3],
        ),
      );

      const rows = await txRepo.find({ where: { workspaceId }, order: { transactionDate: 'ASC' } });
      expect(rows.map(row => [row.cryptoLeg, row.transactionType, row.cryptoReward])).toEqual([
        ['value', 'income', false],
        ['value', 'income', false],
        ['value', 'income', true],
      ]);
    });

    it('corrects rows an earlier import stored as earnings, keeping what the person set', async () => {
      const { workspaceId, userId } = await newWorkspace();
      await importer.importCsv(workspaceId, userId, earnFile());
      await asBefore(workspaceId);
      const [noted, ticked] = await txRepo.find({
        where: { workspaceId, paymentPurpose: 'earn', transactionType: TransactionType.EXPENSE },
        order: { transactionDate: 'ASC' },
      });
      const category = await dataSource
        .getRepository(Category)
        .save({ workspaceId, name: 'Invented category', type: CategoryType.EXPENSE });
      await txRepo.update({ id: noted.id }, { comments: 'mine', categoryId: category.id });
      await txRepo.update({ id: ticked.id }, { countsAsFlow: true });

      await expect(importer.importCsv(workspaceId, userId, earnFile())).resolves.toMatchObject({
        imported: 0,
        // Four Earn rows become moves and the reward gets its mark.
        corrected: 5,
      });

      expect(await txRepo.countBy({ workspaceId })).toBe(6);
      expect(await txRepo.countBy({ workspaceId, cryptoLeg: 'move' })).toBe(5);
      expect(await txRepo.findOneByOrFail({ id: noted.id })).toMatchObject({
        cryptoLeg: 'move',
        comments: 'mine',
        categoryId: category.id,
        transferPairId: expect.any(String),
      });
      // Ticked by hand: it stays counted, so it is not paired (pairing clears the tick).
      expect(await txRepo.findOneByOrFail({ id: ticked.id })).toMatchObject({
        cryptoLeg: 'move',
        countsAsFlow: true,
        transferPairId: null,
      });
      expect(await txRepo.countBy({ workspaceId, cryptoReward: true })).toBe(1);
      expect(await held(workspaceId, 'ETH')).toBe('1.1');

      const again = await importer.importCsv(workspaceId, userId, earnFile());
      expect(again.imported).toBe(0);
      expect(again).not.toHaveProperty('corrected');
      expect(await txRepo.countBy({ workspaceId })).toBe(6);

      // Unticked since: the next import gives the move the pair it was left without.
      await txRepo.update({ id: ticked.id }, { countsAsFlow: false });
      await importer.importCsv(workspaceId, userId, earnFile());
      expect((await txRepo.findOneByOrFail({ id: ticked.id })).transferPairId).not.toBeNull();
    });

    it('leaves no corrected move without its pair when the pairing fails', async () => {
      const { workspaceId, userId } = await newWorkspace();
      await importer.importCsv(workspaceId, userId, earnFile());
      await asBefore(workspaceId);
      await dataSource.query(
        `CREATE FUNCTION refuse_pair() RETURNS trigger AS $$ BEGIN
           IF NEW.transfer_pair_id IS NOT NULL THEN RAISE EXCEPTION 'connection lost'; END IF;
           RETURN NEW; END $$ LANGUAGE plpgsql;
         CREATE TRIGGER refuse_pair BEFORE UPDATE ON transactions
           FOR EACH ROW EXECUTE FUNCTION refuse_pair()`,
      );
      try {
        await expect(importer.importCsv(workspaceId, userId, earnFile())).rejects.toThrow();
      } finally {
        await dataSource.query('DROP FUNCTION refuse_pair() CASCADE');
      }

      await importer.importCsv(workspaceId, userId, earnFile());

      expect(await txRepo.countBy({ workspaceId, cryptoLeg: 'move', transferPairId: IsNull() })).toBe(
        0,
      );
    });

    it('moves a row stored under a staked code to its coin, without a second row', async () => {
      const { workspaceId, userId } = await newWorkspace();
      const file = kraken([daysAgo(50), 'transfer', 'stakingfromspot', 'ETH2.S', 2]);
      await importer.importCsv(workspaceId, userId, file);
      await txRepo.update({ workspaceId }, { cryptoAsset: 'ETH2' });

      await expect(importer.importCsv(workspaceId, userId, file)).resolves.toMatchObject({
        imported: 0,
      });

      expect(await txRepo.countBy({ workspaceId })).toBe(1);
      expect((await rowsOf(workspaceId, 'ETH'))).toHaveLength(1);
    });

    it('replaces a row left waiting under the old reading', async () => {
      const { workspaceId, userId } = await newWorkspace();
      const file = kraken(
        [daysAgo(60), 'deposit', '', 'TON', 10],
        [daysAgo(50), 'earn', 'allocation', 'TON', -4],
      );
      await importer.importCsv(workspaceId, userId, file);
      const wallet = await exchangeWallet(workspaceId);
      await walletRepo.update(wallet.id, {
        awaitingCoin: (wallet.awaitingCoin ?? []).map(row =>
          row.entry.kind === 'move' && row.entry.amount < 0
            ? {
                ...row,
                ref: row.ref.replace('|move|', '|value|'),
                side: 'expense' as const,
                entry: { ...row.entry, kind: 'earn' as const, description: 'earn' },
              }
            : row,
        ),
      });

      await importer.importCsv(workspaceId, userId, file);

      const waiting = (await exchangeWallet(workspaceId)).awaitingCoin ?? [];
      expect(waiting.map(row => [row.entry.amount, row.entry.kind])).toEqual([
        [10, 'move'],
        [-4, 'move'],
      ]);
    });

    it('corrects only the importing workspace, and only its exchange account', async () => {
      const mine = await newWorkspace();
      const other = await newWorkspace();
      for (const { workspaceId, userId } of [mine, other]) {
        await importer.importCsv(workspaceId, userId, earnFile());
        await asBefore(workspaceId);
      }
      // A row of another wallet of mine under the same hash: not from this account.
      const chain = await walletRepo.save(
        walletRepo.create({
          workspaceId: mine.workspaceId,
          address: '0x1111111111111111111111111111111111111111',
          kind: CryptoWalletKind.ONCHAIN,
          chainId: 1,
          label: 'Elsewhere',
          balances: [],
        }),
      );
      const [{ id: copy }] = await dataSource.query(
        `INSERT INTO transactions (workspace_id, crypto_wallet_id, crypto_tx_hash, crypto_asset,
            crypto_amount, crypto_leg, transaction_type, transaction_date, counterparty_name,
            payment_purpose, currency)
         SELECT workspace_id, $2, crypto_tx_hash, crypto_asset, crypto_amount, crypto_leg,
            transaction_type, transaction_date, counterparty_name, payment_purpose, currency
           FROM transactions WHERE workspace_id = $1 AND payment_purpose = 'earn' LIMIT 1
         RETURNING id`,
        [mine.workspaceId, chain.id],
      );

      await importer.importCsv(mine.workspaceId, mine.userId, earnFile());

      expect(await txRepo.countBy({ workspaceId: other.workspaceId, cryptoLeg: 'value' })).toBe(5);
      expect(await txRepo.countBy({ workspaceId: other.workspaceId, cryptoReward: true })).toBe(0);
      expect(await txRepo.findOneByOrFail({ id: copy })).toMatchObject({ cryptoLeg: 'value' });
    });

    it('takes a row of another wallet under the same hash for no row of the account', async () => {
      const { workspaceId, userId } = await newWorkspace();
      await importer.importCsv(workspaceId, userId, earnFile());
      const elsewhere = await walletRepo.save(
        walletRepo.create({
          workspaceId,
          address: null,
          kind: CryptoWalletKind.MANUAL,
          chainId: 0,
          label: 'Elsewhere',
          balances: [],
        }),
      );
      // The only row under this hash now belongs to the other wallet.
      const moved = await txRepo.findOneByOrFail({ workspaceId, cryptoReward: true });
      await txRepo.update(moved.id, { cryptoWalletId: elsewhere.id, cryptoReward: false });

      await expect(importer.importCsv(workspaceId, userId, earnFile())).resolves.toMatchObject({
        imported: 1,
      });
      expect(await txRepo.findOneByOrFail({ id: moved.id })).toMatchObject({ cryptoReward: false });
    });
  });
});
