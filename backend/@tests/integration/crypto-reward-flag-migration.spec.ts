/**
 * Integration test — the AddCryptoReward migration on a database holding rows.
 *
 * Up flags the rewards among the rows an exchange file left and nothing it cannot tell apart;
 * down takes the column away. Invented rows only.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import * as entityIndex from '../../src/entities';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_crypto_reward_migration_${process.pid}`;

function scratchUrl(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

const ENTITIES = Object.values(entityIndex).filter(
  (value): value is Function => typeof value === 'function',
);

const THIS_MIGRATION = '1796256400000-AddCryptoReward.ts';

function loadMigrations(): Function[] {
  const modules = import.meta.glob<Record<string, unknown>>('../../src/migrations/*.ts', {
    eager: true,
  });
  const files = Object.keys(modules).sort();
  const last = files.findIndex(file => file.endsWith(`/${THIS_MIGRATION}`));
  if (last < 0) throw new Error(`${THIS_MIGRATION} not found`);
  return files
    .slice(0, last + 1)
    .flatMap(file =>
      Object.values(modules[file]).filter(
        (value): value is Function => typeof value === 'function',
      ),
    );
}

/** `[exchange, purpose, leg, type, paired, flagged]`. */
const ROWS: Array<[string, string, string, string, boolean, boolean]> = [
  ['binance', 'Simple Earn Flexible Interest', 'value', 'income', false, true],
  ['binance', 'Staking Rewards · no price for this date', 'value', 'income', false, true],
  ['binance', 'Simple Earn Locked Rewards', 'value', 'income', false, true],
  // Moves into and out of Earn, stored as earnings before #1928.
  ['binance', 'Simple Earn Flexible Redemption', 'value', 'income', false, false],
  ['binance', 'Simple Earn Locked Subscription', 'value', 'income', false, false],
  ['binance', 'Token Swap - Distribution', 'value', 'income', false, false],
  // An airdrop is not earned by holding, and a bare `Distribution` does not say what it paid for.
  ['binance', 'Distribution', 'value', 'income', false, false],
  ['binance', 'Airdrop Assets', 'value', 'income', false, false],
  ['binance', 'Simple Earn Flexible Airdrop', 'value', 'income', false, false],
  ['binance', 'Launchpool Distribution', 'value', 'income', false, true],
  ['binance', 'Staking Distribution', 'value', 'income', false, true],
  // Binance's names for what Launchpool pays say "Airdrop".
  ['binance', 'Launchpool Airdrop - System Distribution', 'value', 'income', false, true],
  // Trades, not earnings, even once unlinked by hand.
  ['binance', 'Staking Redemption', 'value', 'income', false, false],
  ['binance', 'Launchpool Subscription/Redemption', 'value', 'income', false, false],
  ['binance', 'Simple Earn Flexible Interest', 'move', 'income', false, false],
  ['binance', 'Buy', 'value', 'income', true, false],
  ['binance', 'Deposit', 'value', 'income', false, false],
  ['binance', 'Simple Earn Flexible Interest', 'value', 'expense', false, false],
  ['coinbase', 'Rewards Income — 0.01 ETH', 'value', 'income', false, true],
  ['coinbase', 'Receive — Received 1 ETH from Coinbase Earn', 'value', 'income', false, false],
  ['kraken', 'staking', 'value', 'income', false, true],
  // A bare `earn` was also how a move into Earn was stored: not told apart, not flagged.
  ['kraken', 'earn', 'value', 'income', false, false],
  ['kraken', 'deposit', 'move', 'income', true, false],
];

describe('AddCryptoReward on a database holding rows', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });
  let dataSource: DataSource;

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
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  const hasColumn = async () =>
    (
      await dataSource.query(
        `SELECT 1 FROM information_schema.columns
          WHERE table_name = 'transactions' AND column_name = 'crypto_reward'`,
      )
    ).length === 1;

  it('flags the rewards of exchange files, up again after down', async () => {
    // Down first: the rows are written as they were before this migration.
    await dataSource.undoLastMigration();
    expect(await hasColumn()).toBe(false);
    const [{ id: workspaceId }] = await dataSource.query(
      `INSERT INTO workspaces (name, currency) VALUES ('Migrated', 'USD') RETURNING id`,
    );
    const insert = (hash: string, row: (typeof ROWS)[number]) =>
      dataSource.query(
        `INSERT INTO transactions (workspace_id, crypto_tx_hash, crypto_asset, crypto_amount,
            payment_purpose, crypto_leg, transaction_type, transfer_pair_id, transaction_date,
            counterparty_name, currency)
         VALUES ($1, $2, 'ETH', 1, $3, $4, $5, $6, '2026-05-01', 'ACME', 'USD')`,
        [workspaceId, hash, row[1], row[2], row[3], row[4] ? randomUUID() : null],
      );
    for (const [index, row] of ROWS.entries()) await insert(`csv:${row[0]}:${index}`, row);
    // A chain row with a reward's words is no file row.
    await insert('0xchain', ['binance', 'Interest', 'value', 'income', false, false]);
    const flagged = async () =>
      (
        await dataSource.query(
          `SELECT crypto_tx_hash AS hash FROM transactions WHERE crypto_reward ORDER BY 1`,
        )
      ).map((found: { hash: string }) => found.hash);

    await dataSource.runMigrations();

    expect(await flagged()).toEqual(
      ROWS.flatMap((row, index) => (row[5] ? [`csv:${row[0]}:${index}`] : [])).sort(),
    );
    await dataSource.undoLastMigration();
    expect(await hasColumn()).toBe(false);
    expect((await dataSource.query('SELECT count(*)::int AS n FROM transactions'))[0].n).toBe(
      ROWS.length + 1,
    );
    await dataSource.runMigrations();
    expect(await flagged()).toHaveLength(ROWS.filter(row => row[5]).length);
  });
});
