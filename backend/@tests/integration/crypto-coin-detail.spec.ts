/**
 * Integration test — one coin's card (`GET /crypto/holdings/:asset`), crypto plan PR 3.
 *
 * Real tables and the real queries; CoinGecko and the exchange rates are stubs. Invented
 * workspaces, wallets and prices. Covers what the plan and the coordinating agent asked for:
 * a day without a rate is null, a coin without purchases has no average price, two
 * workspaces using one ticker for different coins never see each other's, a CoinGecko
 * refusal still opens the card, and a chain spam token is not merged into an exchange coin.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';
import * as entityIndex from '../../src/entities';
import {
  CryptoPrice,
  CryptoWallet,
  CryptoWalletKind,
  Transaction,
  TransactionType,
  Workspace,
  WorkspaceCoin,
} from '../../src/entities';
import { addDays, formatDay } from '../../src/common/recurrence/date-only';
import { CryptoCoinDetailService } from '../../src/modules/crypto/crypto-coin-detail.service';
import { CryptoCoinsService } from '../../src/modules/crypto/crypto-coins.service';
import { CryptoHoldingsService } from '../../src/modules/crypto/crypto-holdings.service';
import { PriceUnavailableError } from '../../src/modules/crypto/crypto-price.service';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_crypto_coin_card_${process.pid}`;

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

const TODAY = formatDay(new Date());
const daysAgo = (days: number): string => addDays(TODAY, -days);
/** USD → EUR, quoted only from this many days back: the days before have no rate. */
const RATE_FROM_DAYS = 100;
const USD_EUR = 0.5;

/** A cache that keeps what it is given, as Redis would; the top 250 is empty, so never asked. */
function memoryCache() {
  const store = new Map<string, unknown>([['crypto-coins:top250:v1', []]]);
  return {
    get: vi.fn(async (key: string) => store.get(key)),
    set: vi.fn(async (key: string, value: unknown) => void store.set(key, value)),
  };
}

describe('the coin card (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let walletRepo: Repository<CryptoWallet>;
  let priceRepo: Repository<CryptoPrice>;
  const prime = vi.fn(async () => undefined);
  /** Today's USD price per ticker; a ticker absent here has no price. */
  const quotes: Record<string, number> = {};

  function service(): CryptoCoinDetailService {
    const prices = {
      primeHistoricalPrices: prime,
      getCurrentUsdQuotes: vi.fn(async (ids: Record<string, string>, assets: string[]) =>
        Object.fromEntries(
          assets
            .filter(asset => ids[asset] && quotes[asset] !== undefined)
            .map(asset => [asset, { price: quotes[asset], asOf: null }]),
        ),
      ),
    };
    const exchangeRates = {
      // No CHF quote at all.
      getRateOrNull: vi.fn(async (from: string, to: string) =>
        from === to ? 1 : from === 'CHF' ? null : USD_EUR,
      ),
      // One quote, RATE_FROM_DAYS ago: forward-filled after it, nothing before it.
      getRateCurve: vi.fn(async () => [{ date: daysAgo(RATE_FROM_DAYS), rate: USD_EUR }]),
    };
    const cache = memoryCache();
    const coins = new CryptoCoinsService(
      dataSource.getRepository(WorkspaceCoin),
      cache as never,
      prices as never,
      {} as never,
    );
    const holdings = new CryptoHoldingsService(
      walletRepo,
      txRepo,
      dataSource.getRepository(Workspace),
      prices as never,
      exchangeRates as never,
      coins,
    );
    return new CryptoCoinDetailService(
      walletRepo,
      txRepo,
      priceRepo,
      cache as never,
      holdings,
      coins,
      prices as never,
      exchangeRates as never,
    );
  }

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
    priceRepo = dataSource.getRepository(CryptoPrice);
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  beforeEach(() => {
    prime.mockReset();
    prime.mockResolvedValue(undefined);
    for (const key of Object.keys(quotes)) delete quotes[key];
  });

  const workspace = async (currency = 'EUR') =>
    (await dataSource.getRepository(Workspace).save({ name: 'Coin card', currency })).id;

  const wallet = (
    workspaceId: string,
    kind: CryptoWalletKind,
    balances: Array<{ asset: string; amount: string; costPerUnit?: number }>,
    label: string,
  ) =>
    walletRepo.save(
      walletRepo.create({
        workspaceId,
        kind,
        address:
          kind === CryptoWalletKind.ONCHAIN
            ? `0x${randomUUID().replace(/-/g, '').padEnd(40, '0')}`
            : null,
        chainId: kind === CryptoWalletKind.ONCHAIN ? 1 : 0,
        label,
        balances,
      }),
    );

  let hash = 0;
  const row = (
    workspaceId: string,
    walletId: string,
    asset: string,
    direction: 'in' | 'out',
    amount: string,
    value: number | null,
    day: string,
    leg = 'value',
  ) =>
    txRepo.save(
      txRepo.create({
        workspaceId,
        cryptoWalletId: walletId,
        cryptoAsset: asset,
        cryptoAmount: amount,
        cryptoTxHash: `0xcard${(hash += 1)}`,
        cryptoLeg: leg,
        counterpartyName: 'ACME Exchange',
        paymentPurpose: 'Transfer',
        transactionDate: new Date(`${day}T12:00:00Z`),
        transactionType: direction === 'in' ? TransactionType.INCOME : TransactionType.EXPENSE,
        amount: value,
        debit: direction === 'in' ? null : value,
        credit: direction === 'in' ? value : null,
        currency: 'EUR',
        isVerified: true,
      }),
    );

  const storePrices = (coingeckoId: string, usd: number, fromDays = 364) =>
    priceRepo.save(
      Array.from({ length: fromDays + 1 }, (_, index) => ({
        coingeckoId,
        priceDate: daysAgo(index),
        usd: String(usd),
      })),
    );

  it('gives a day without a rate null, never zero, and marks buys and sells but not moves', async () => {
    const workspaceId = await workspace();
    const exchange = await wallet(workspaceId, CryptoWalletKind.EXCHANGE, [
      { asset: 'SOL', amount: '3' },
    ], 'ACME Exchange');
    await row(workspaceId, exchange.id, 'SOL', 'in', '5', 400, daysAgo(200));
    await row(workspaceId, exchange.id, 'SOL', 'out', '2', 300, daysAgo(50));
    await row(workspaceId, exchange.id, 'SOL', 'out', '1', null, daysAgo(40), 'move');
    // Older than the chart's year: only in the list.
    await row(workspaceId, exchange.id, 'SOL', 'in', '1', 50, daysAgo(500));
    await storePrices('solana', 100);
    quotes.SOL = 100;

    const card = await service().detail(workspaceId, 'sol');

    expect(card).toMatchObject({ asset: 'SOL', coinId: 'solana', name: 'Solana', amount: '3' });
    expect(card.history.status).toBe('ready');
    const priceOn = (days: number) =>
      card.history.points.find(point => point.date === daysAgo(days))?.price;
    expect(priceOn(RATE_FROM_DAYS + 1)).toBeNull();
    expect(priceOn(RATE_FROM_DAYS)).toBe(100 * USD_EUR);
    expect(card.history.points.some(point => point.price === 0)).toBe(false);
    // The card names the missing rate from the first day the chart lacked it.
    expect(card.missingRates).toEqual(['USD']);
    expect(card.missing).toEqual([{ currency: 'USD', firstDay: daysAgo(364) }]);
    expect(card.trades).toEqual([
      { date: daysAgo(200), direction: 'in', amount: 5 },
      { date: daysAgo(50), direction: 'out', amount: 2 },
    ]);
    // The purchase 500 days ago is only in the list, and the card says so.
    expect(card.olderTrades).toBe(true);
    // Everything the store needed was there: CoinGecko was not asked.
    expect(prime).not.toHaveBeenCalled();
  });

  it('opens a coin without purchases with no average price and no gain', async () => {
    const workspaceId = await workspace();
    await wallet(workspaceId, CryptoWalletKind.MANUAL, [{ asset: 'BTC', amount: '0.2' }], 'Mine');
    quotes.BTC = 50_000;

    const card = await service().detail(workspaceId, 'BTC');

    expect(card.holding).toMatchObject({ asset: 'BTC', avgCost: null, unrealized: null });
    expect(card.holding?.value).toBe(0.2 * 50_000 * USD_EUR);
    expect(card.trades).toEqual([]);
    expect(card.olderTrades).toBe(false);
  });

  it('sums a coin held in two places to the row amount, and leaves a chain spam token out', async () => {
    const workspaceId = await workspace();
    await dataSource
      .getRepository(WorkspaceCoin)
      .save({ workspaceId, ticker: 'ZZQ', coingeckoId: 'zzq-coin-one', name: 'Zzq One' });
    const exchange = await wallet(workspaceId, CryptoWalletKind.EXCHANGE, [
      { asset: 'ZZQ', amount: '4' },
    ], 'ACME Exchange');
    await wallet(workspaceId, CryptoWalletKind.MANUAL, [{ asset: 'ZZQ', amount: '1.5' }], 'Mine');
    // A token on a chain calling itself ZZQ: known by no contract, so not this coin.
    const chain = await wallet(workspaceId, CryptoWalletKind.ONCHAIN, [
      { asset: 'ZZQ', amount: '1000000' },
    ], 'Hot wallet');
    await row(workspaceId, exchange.id, 'ZZQ', 'in', '4', 8, daysAgo(10));
    await row(workspaceId, chain.id, 'ZZQ', 'in', '1000000', null, daysAgo(5));
    quotes.ZZQ = 2;
    await storePrices('zzq-coin-one', 2);

    const detail = service();
    const card = await detail.detail(workspaceId, 'ZZQ');

    expect(card).toMatchObject({ coinId: 'zzq-coin-one', name: 'Zzq One', amount: '5.5' });
    expect(card.places.map(place => [place.kind, place.amount])).toEqual([
      ['exchange', '4'],
      ['manual', '1.5'],
    ]);
    expect(card.holding?.amount).toBe('5.5');
    expect(card.trades).toEqual([{ date: daysAgo(10), direction: 'in', amount: 4 }]);
    const list = await detail.transactions(workspaceId, 'zzq', 100, null);
    expect(list.map(item => item.walletId)).toEqual([exchange.id]);
  });

  it('keeps two workspaces that use one ticker for different coins apart', async () => {
    const [a, b] = [await workspace(), await workspace()];
    const coins = dataSource.getRepository(WorkspaceCoin);
    await coins.save({ workspaceId: a, ticker: 'QQX', coingeckoId: 'qqx-alpha', name: 'Qqx Alpha' });
    await coins.save({ workspaceId: b, ticker: 'QQX', coingeckoId: 'qqx-beta', name: 'Qqx Beta' });
    const walletA = await wallet(a, CryptoWalletKind.EXCHANGE, [{ asset: 'QQX', amount: '7' }], 'A');
    const walletB = await wallet(b, CryptoWalletKind.EXCHANGE, [{ asset: 'QQX', amount: '9' }], 'B');
    await row(a, walletA.id, 'QQX', 'in', '7', 70, daysAgo(3));
    await row(b, walletB.id, 'QQX', 'in', '9', 9000, daysAgo(20));
    await storePrices('qqx-alpha', 10);
    await storePrices('qqx-beta', 1000);
    // Today's quote stub goes by ticker; the chart's past days read each coin's own stored prices.
    quotes.QQX = 10;
    // Only A holds this one.
    await wallet(a, CryptoWalletKind.MANUAL, [{ asset: 'QQY', amount: '1' }], 'A manual');

    const detail = service();
    const card = await detail.detail(a, 'QQX');

    expect(card).toMatchObject({ coinId: 'qqx-alpha', name: 'Qqx Alpha', amount: '7' });
    expect(card.places.map(place => place.walletId)).toEqual([walletA.id]);
    const last = card.history.points.find(point => point.date === daysAgo(1));
    expect(last?.price).toBe(10 * USD_EUR);
    expect(card.trades).toEqual([{ date: daysAgo(3), direction: 'in', amount: 7 }]);
    // B opens the same ticker: its own coin, place, price and trade, none of A's.
    const cardB = await detail.detail(b, 'QQX');
    expect(cardB).toMatchObject({ coinId: 'qqx-beta', name: 'Qqx Beta', amount: '9' });
    expect(cardB.places.map(place => place.walletId)).toEqual([walletB.id]);
    expect(cardB.trades).toEqual([{ date: daysAgo(20), direction: 'in', amount: 9 }]);
    expect(cardB.history.points.find(point => point.date === daysAgo(1))?.price).toBe(
      1000 * USD_EUR,
    );
    const listB = await detail.transactions(b, 'QQX', 100, null);
    expect(listB.map(item => item.walletId)).toEqual([walletB.id]);
    await expect(detail.detail(b, 'QQY')).rejects.toMatchObject({ status: 404 });
  });

  it('opens the card when CoinGecko refuses the history, says so, and does not ask again at once', async () => {
    const workspaceId = await workspace();
    await wallet(workspaceId, CryptoWalletKind.MANUAL, [
      { asset: 'PEPE', amount: '1000', costPerUnit: 0.001 },
    ], 'Mine');
    quotes.PEPE = 0.002;
    prime.mockRejectedValue(new PriceUnavailableError('CoinGecko refused (HTTP 429)'));

    const detail = service();
    const card = await detail.detail(workspaceId, 'PEPE');

    expect(card.history.status).toBe('unavailable');
    expect(card.holding).toMatchObject({ asset: 'PEPE', avgCost: 0.001 });
    expect(card.places).toHaveLength(1);
    await detail.detail(workspaceId, 'PEPE');
    expect(prime).toHaveBeenCalledTimes(1);
  });

  it('draws the stored year when CoinGecko fails on the last days, with a gap for each day it lacks', async () => {
    const workspaceId = await workspace('USD');
    await dataSource
      .getRepository(WorkspaceCoin)
      .save({ workspaceId, ticker: 'QZH', coingeckoId: 'qzh-coin', name: 'Qzh' });
    await wallet(workspaceId, CryptoWalletKind.EXCHANGE, [{ asset: 'QZH', amount: '2' }], 'X');
    await storePrices('qzh-coin', 4);
    await priceRepo.delete({ coingeckoId: 'qzh-coin', priceDate: daysAgo(1) });
    await priceRepo.delete({ coingeckoId: 'qzh-coin', priceDate: daysAgo(30) });
    quotes.QZH = 4;
    // Not a refusal: a page that is not a price list. The card opens all the same.
    prime.mockRejectedValue(new SyntaxError('Unexpected token < in JSON'));

    const card = await service().detail(workspaceId, 'QZH');

    expect(card.history.status).toBe('unavailable');
    const missing = card.history.points.filter(point => point.price === null);
    expect(missing.map(point => point.date).sort()).toEqual([daysAgo(30), daysAgo(1)].sort());
    expect(card.history.points.some(point => point.price === 0)).toBe(false);
  });

  it('asks CoinGecko for a young coin once a day, even when its first days stay missing', async () => {
    const workspaceId = await workspace('USD');
    await dataSource
      .getRepository(WorkspaceCoin)
      .save({ workspaceId, ticker: 'QZN', coingeckoId: 'qzn-coin', name: 'Qzn' });
    await wallet(workspaceId, CryptoWalletKind.EXCHANGE, [{ asset: 'QZN', amount: '1' }], 'X');
    // Listed ten days ago: CoinGecko has nothing before, so the gap stays after the fetch.
    await storePrices('qzn-coin', 2, 10);
    quotes.QZN = 2;

    const detail = service();
    await detail.detail(workspaceId, 'QZN');
    await detail.detail(workspaceId, 'QZN');

    expect(prime).toHaveBeenCalledTimes(1);
  });

  it('asks nothing for the year of a known coin without a price today', async () => {
    const workspaceId = await workspace();
    await dataSource
      .getRepository(WorkspaceCoin)
      .save({ workspaceId, ticker: 'QZP', coingeckoId: 'qzp-coin', name: 'Qzp' });
    await wallet(workspaceId, CryptoWalletKind.EXCHANGE, [{ asset: 'QZP', amount: '3' }], 'X');

    const card = await service().detail(workspaceId, 'QZP');

    expect(card).toMatchObject({ coinId: 'qzp-coin', name: 'Qzp', holding: null, amount: '3' });
    expect(card.history).toEqual({ status: 'none', points: [] });
    expect(prime).not.toHaveBeenCalled();
  });

  it('opens a coin no coin is known for, says it waits for the choice, and asks CoinGecko nothing', async () => {
    const workspaceId = await workspace();
    await walletRepo.save(
      walletRepo.create({
        workspaceId,
        kind: CryptoWalletKind.EXCHANGE,
        address: null,
        chainId: 0,
        label: 'ACME Exchange',
        balances: [{ asset: 'S', amount: '12' }],
        awaitingCoin: [
          {
            ref: '0xs|S|value|income',
            asset: 'S',
            day: daysAgo(2),
            side: 'income',
            entry: {} as never,
          },
        ],
      }),
    );

    const card = await service().detail(workspaceId, 's');

    expect(card).toMatchObject({
      asset: 'S',
      coinId: null,
      name: null,
      holding: null,
      needsCoin: true,
      amount: '12',
      history: { status: 'none', points: [] },
      waiting: { coin: 1, price: 0, rate: 0 },
    });
    expect(prime).not.toHaveBeenCalled();
  });

  describe('earned over the year', () => {
    const reward = async (
      workspaceId: string,
      walletId: string,
      amount: string,
      value: number | null,
      day: string,
      over: Partial<Transaction> = {},
    ) => {
      const saved = await row(workspaceId, walletId, 'SOL', 'in', amount, value, day);
      await txRepo.update(saved.id, { cryptoReward: true, ...over });
    };
    const account = (workspaceId: string) =>
      wallet(workspaceId, CryptoWalletKind.EXCHANGE, [{ asset: 'SOL', amount: '3' }], 'Kraken');

    it('sums the rewards of the last 365 days at the price of their day', async () => {
      const workspaceId = await workspace();
      const exchange = await account(workspaceId);
      await reward(workspaceId, exchange.id, '0.1', 8, daysAgo(10));
      await reward(workspaceId, exchange.id, '0.02', 2.5, daysAgo(364));
      await reward(workspaceId, exchange.id, '5', 500, daysAgo(365));
      await reward(workspaceId, exchange.id, '7', 700, daysAgo(5), { isDuplicate: true });
      // Income that is no reward: coins received.
      await row(workspaceId, exchange.id, 'SOL', 'in', '1', 90, daysAgo(3));
      const other = await workspace();
      await reward(other, (await account(other)).id, '9', 900, daysAgo(4));

      const card = await service().detail(workspaceId, 'SOL');

      expect(card.earned).toEqual({ amount: '0.12', value: 10.5 });
    });

    it('adds tiny rewards up before rounding to cents', async () => {
      const workspaceId = await workspace();
      const exchange = await account(workspaceId);
      // 0.00006 SOL at the stored price is under half a cent: each was booked as 0.
      for (const age of [10, 11, 12]) {
        await reward(workspaceId, exchange.id, '0.00006', 0, daysAgo(age));
      }
      await storePrices('solana', 100);

      const card = await service().detail(workspaceId, 'SOL');

      expect(card.earned).toEqual({ amount: '0.00018', value: 0.01 });
    });

    const commission = async (
      workspaceId: string,
      walletId: string,
      amount: string,
      value: number,
      day: string,
      documentNumber: string,
    ) => {
      const saved = await row(workspaceId, walletId, 'SOL', 'out', amount, value, day, 'fee');
      await txRepo.update(saved.id, { documentNumber, cryptoTxHash: `csv:kraken:${saved.id}` });
    };

    it('takes the commission charged on a reward off what it earned', async () => {
      const workspaceId = await workspace();
      const exchange = await account(workspaceId);
      await reward(workspaceId, exchange.id, '0.1', 8, daysAgo(10), { documentNumber: 'TX-1' });
      await commission(workspaceId, exchange.id, '0.02', 1.6, daysAgo(10), 'TX-1|fee');
      // A reward without a commission, and a commission of something else.
      await reward(workspaceId, exchange.id, '0.05', 4, daysAgo(8), { documentNumber: 'TX-2' });
      await commission(workspaceId, exchange.id, '0.3', 24, daysAgo(8), 'TX-9|fee');

      const card = await service().detail(workspaceId, 'SOL');

      expect(card.earned).toEqual({ amount: '0.13', value: 10.4 });
    });

    it('turns a reward booked in another currency at its day', async () => {
      const workspaceId = await workspace();
      const exchange = await account(workspaceId);
      await reward(workspaceId, exchange.id, '0.1', 8, daysAgo(10), { currency: 'USD' });

      const card = await service().detail(workspaceId, 'SOL');

      expect(card.earned).toEqual({ amount: '0.1', value: 8 * USD_EUR });
    });

    it.each([
      ['has no price', null, {}],
      ['has no rate on its day', 8, { currency: 'CHF' }],
    ])('gives the coins and no money when a reward %s', async (_, value, over) => {
      const workspaceId = await workspace();
      const exchange = await account(workspaceId);
      await reward(workspaceId, exchange.id, '0.1', 8, daysAgo(10));
      await reward(workspaceId, exchange.id, '0.2', value, daysAgo(20), over);

      const card = await service().detail(workspaceId, 'SOL');

      expect(card.earned).toEqual({ amount: '0.3', value: null });
    });

    it('counts a reward still waiting for its coin, with the money incomplete', async () => {
      const workspaceId = await workspace();
      await walletRepo.save(
        walletRepo.create({
          workspaceId,
          kind: CryptoWalletKind.EXCHANGE,
          address: null,
          chainId: 0,
          label: 'Kraken',
          balances: [{ asset: 'S', amount: '12' }],
          awaitingCoin: [
            {
              ref: 'csv:kraken:1|S|value|income',
              asset: 'S',
              day: daysAgo(2),
              side: 'income',
              entry: {
                reference: 'TX-1',
                date: daysAgo(2),
                asset: 'S',
                amount: 0.5,
                kind: 'earn',
                description: 'earn reward',
              },
            },
          ],
        }),
      );

      const card = await service().detail(workspaceId, 'S');

      expect(card.earned).toEqual({ amount: '0.5', value: null });
    });

    it('says nothing for a coin without rewards', async () => {
      const workspaceId = await workspace();
      const exchange = await account(workspaceId);
      await row(workspaceId, exchange.id, 'SOL', 'in', '1', 90, daysAgo(3));

      expect(await service().detail(workspaceId, 'SOL')).not.toHaveProperty('earned');
    });
  });
});
