/**
 * Integration test — an exchange import that loses no rows.
 *
 * Real tables, the real price service and the real import; CoinGecko is a
 * stubbed `fetch` that answers the way the free tier does, and the rate to the
 * workspace currency is 1. Invented coins, amounts and dates.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';
import { EffectRuntime } from '../../src/common/effect/effect-runtime';
import { formatDay } from '../../src/contracts/money/day';
import * as entityIndex from '../../src/entities';
import { CryptoWallet, ExchangeRate, Transaction, User, Workspace } from '../../src/entities';
import { CryptoHoldingsService } from '../../src/modules/crypto/crypto-holdings.service';
import { CryptoImportService } from '../../src/modules/crypto/crypto-import.service';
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
const ETH_USD = 2000;

const BINANCE_HEADER = 'User_ID,UTC_Time,Account,Operation,Coin,Change,Remark';
const binance = (...rows: Array<[day: string, operation: string, coin: string, change: number]>) =>
  [
    BINANCE_HEADER,
    ...rows.map(([day, operation, coin, change]) =>
      ['100', `${day} 09:00:00`, 'Spot', operation, coin, change, ''].join(','),
    ),
  ].join('\n');

/** How the stubbed CoinGecko answers: the history endpoint after `historyBudget` calls says 429. */
interface Gecko {
  historyBudget: number;
  rangeAnswers: boolean;
  calls: string[];
}

function stubCoinGecko(gecko: Gecko): void {
  const tooMany = () =>
    new Response('{}', { status: 429, headers: { 'retry-after': '60' } });
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    gecko.calls.push(url);
    if (url.includes('/market_chart/range')) {
      if (!gecko.rangeAnswers) return tooMany();
      const params = new URL(url).searchParams;
      const prices: [number, number][] = [];
      for (let t = Number(params.get('from')) * 1000; t <= Number(params.get('to')) * 1000; t += DAY_MS) {
        prices.push([t, ETH_USD]);
      }
      return new Response(JSON.stringify({ prices }), { status: 200 });
    }
    if (url.includes('/history')) {
      if (gecko.historyBudget <= 0) return tooMany();
      gecko.historyBudget -= 1;
      return new Response(JSON.stringify({ market_data: { current_price: { usd: ETH_USD } } }), {
        status: 200,
      });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
}

describe('exchange import loses no rows (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let walletRepo: Repository<CryptoWallet>;
  let importer: CryptoImportService;
  let gecko: Gecko;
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
    const workspaceRepo = dataSource.getRepository(Workspace);
    const prices = new CryptoPriceService(
      dataSource.getRepository(ExchangeRate),
      new EffectRuntime(),
    );
    const rates = { getRateOrNull: vi.fn(async () => 1) };
    const balance = { writePortfolioSnapshot: vi.fn().mockResolvedValue(undefined) };
    const holdings = new CryptoHoldingsService(
      walletRepo,
      txRepo,
      workspaceRepo,
      prices,
      rates as never,
    );
    importer = new CryptoImportService(
      walletRepo,
      txRepo,
      prices,
      rates as never,
      holdings,
      balance as never,
    );
  });

  beforeEach(async () => {
    gecko = { historyBudget: 1000, rangeAnswers: true, calls: [] };
    stubCoinGecko(gecko);
    // A price stored by one test must not answer for the next.
    await dataSource.query(`DELETE FROM exchange_rates`);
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

  const held = async (workspaceId: string, asset: string) =>
    (await walletRepo.findOneByOrFail({ workspaceId })).balances.find(
      balance => balance.asset === asset,
    )?.amount;

  // Finding 2: a row no price was found for is not stored, so the next file forgets it.
  it('keeps a coin no price is known for when the next file comes in', async () => {
    const { workspaceId, userId } = await newWorkspace();
    await importer.importCsv(workspaceId, userId, binance([daysAgo(20), 'Deposit', 'ZZQ', 7]));
    expect(await held(workspaceId, 'ZZQ')).toBe('7');

    await importer.importCsv(workspaceId, userId, binance([daysAgo(10), 'Deposit', 'ETH', 1]));

    expect(await held(workspaceId, 'ETH')).toBe('1');
    expect(await held(workspaceId, 'ZZQ')).toBe('7');
  });

  // Finding 3: a known coin on a day older than the free tier serves is dropped, not stored.
  it('stores a BTC row older than a year without an amount, as the chain sync does', async () => {
    const { workspaceId, userId } = await newWorkspace();
    const day = daysAgo(400);

    await importer.importCsv(workspaceId, userId, binance([day, 'Deposit', 'BTC', 0.5]));

    const rows = await txRepo.find({ where: { workspaceId, cryptoAsset: 'BTC' } });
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
      binance(...days.map(day => [day, 'Buy', 'ETH', 0.1] as [string, string, string, number])),
    );

    expect(result.imported).toBe(8);
    const rows = await txRepo.find({ where: { workspaceId, cryptoAsset: 'ETH' } });
    expect(rows.map(row => Number(row.amount))).toEqual(Array(8).fill(0.1 * ETH_USD));
  });
});
