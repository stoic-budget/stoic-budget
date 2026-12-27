/**
 * Integration test — stored rows with no price in the cost basis (#692).
 *
 * A transfer older than the free price source serves is stored without an
 * amount. Its quantity is still known, so it must still move the lots: a gift
 * of coins with no price takes those coins out, a purchase with no price holds
 * coins at an unknown cost. Real tables and the real query; invented rows.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';
import { builtInCoins } from '../helpers/coins-stub';

import * as entityIndex from '../../src/entities';
import { CryptoWallet, Transaction, TransactionType, Workspace } from '../../src/entities';
import { CryptoHoldingsService } from '../../src/modules/crypto/crypto-holdings.service';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_crypto_unpriced_${process.pid}`;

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

const PRICE_NOW = 3000;
const DAY_MS = 86_400_000;
const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY_MS);

describe('unpriced rows in the cost basis (real Postgres, #692)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let walletRepo: Repository<CryptoWallet>;
  let holdings: CryptoHoldingsService;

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
    holdings = new CryptoHoldingsService(
      walletRepo,
      txRepo,
      dataSource.getRepository(Workspace),
      { getCurrentUsdQuotes: vi.fn(async () => ({ ETH: { price: PRICE_NOW, asOf: null } })) } as never,
      { getRateOrNull: vi.fn(async () => 1) } as never,
      builtInCoins() as never,
    );
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  /** A workspace with one wallet holding `balance` ETH and the given rows. */
  async function workspaceWith(
    balance: string,
    rows: Array<{ direction: 'in' | 'out'; eth: string; value: number | null; date: Date }>,
  ): Promise<string> {
    const workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Unpriced', currency: 'USD' })
    ).id;
    const wallet = await walletRepo.save(
      walletRepo.create({
        workspaceId,
        address: `0x${randomUUID().replace(/-/g, '').padEnd(40, '0')}`,
        chainId: 1,
        label: 'Mine',
        balances: [{ asset: 'ETH', amount: balance }],
      }),
    );
    for (const [index, row] of rows.entries()) {
      const income = row.direction === 'in';
      await txRepo.save(
        txRepo.create({
          workspaceId,
          cryptoWalletId: wallet.id,
          cryptoAsset: 'ETH',
          cryptoAmount: row.eth,
          cryptoTxHash: `0x${index}`,
          cryptoLeg: 'value',
          counterpartyName: 'Ethereum address',
          paymentPurpose: row.value === null ? 'No price for this date' : 'Transfer',
          transactionDate: row.date,
          transactionType: income ? TransactionType.INCOME : TransactionType.EXPENSE,
          amount: row.value,
          debit: income ? null : row.value,
          credit: income ? row.value : null,
          currency: 'USD',
          isVerified: true,
        }),
      );
    }
    return workspaceId;
  }

  it('takes a gift with no price out of the lots, so the coin held keeps its own cost', async () => {
    // 2 ETH bought at 1,000, given away 400 days ago (no price), 1 ETH bought at 3,000.
    const workspaceId = await workspaceWith('1', [
      { direction: 'in', eth: '2', value: 2000, date: daysAgo(500) },
      { direction: 'out', eth: '2', value: null, date: daysAgo(400) },
      { direction: 'in', eth: '1', value: 3000, date: daysAgo(30) },
    ]);

    const eth = (await holdings.getHoldings(workspaceId, 'USD')).holdings[0];

    // Before: the gift was left out, three coins averaged 1,666.67 and nothing was flagged.
    expect(eth).toMatchObject({ avgCost: 3000, cost: 3000 });
    // The gift's proceeds are unknown: the realised side is partial.
    expect(eth.basisIncomplete).toBe(true);
  });

  it('lists a sale with no price in the gains report, flagged, and counts no figure of it', async () => {
    // 2 ETH bought at 1,000, 1 ETH sold 400 days ago with no price for that day.
    const workspaceId = await workspaceWith('1', [
      { direction: 'in', eth: '2', value: 2000, date: daysAgo(500) },
      { direction: 'out', eth: '1', value: null, date: daysAgo(400) },
    ]);

    const gains = await holdings.realizedGains(workspaceId);
    const byOwner = await holdings.realizedGainsByOwner(workspaceId);

    // Before: no disposal and incompleteCount 0 - the sale was simply missing.
    expect(gains.disposals).toEqual([
      expect.objectContaining({ amount: 1, proceedsUnknown: true, costIncomplete: true }),
    ]);
    expect(gains).toMatchObject({ incompleteCount: 1, proceeds: 0, gain: 0 });
    expect(byOwner.byOwner[0].disposals).toEqual([
      expect.objectContaining({ amount: 1, proceedsUnknown: true }),
    ]);
  });

  it('matches a sale against a purchase with no price first, and says its cost is unknown', async () => {
    // 1 ETH received two years ago (no price), 1 ETH bought at 3,000, 1 ETH sold at 3,500.
    const workspaceId = await workspaceWith('1', [
      { direction: 'in', eth: '1', value: null, date: daysAgo(730) },
      { direction: 'in', eth: '1', value: 3000, date: daysAgo(200) },
      { direction: 'out', eth: '1', value: 3500, date: daysAgo(30) },
    ]);

    const { disposals } = await holdings.realizedGains(workspaceId);
    const eth = (await holdings.getHoldings(workspaceId, 'USD')).holdings[0];

    // First in, first out: the coin sold is the old one, whose cost nobody knows.
    expect(disposals).toHaveLength(1);
    expect(disposals[0]).toMatchObject({ amount: 0, uncoveredAmount: 1, costIncomplete: true });
    expect(disposals[0].heldDays).toBeGreaterThan(600);
    // The coin left is the one bought at 3,000.
    expect(eth).toMatchObject({ avgCost: 3000, cost: 3000 });
  });
});
