/**
 * Integration test — the AddCryptoAnyCoin migration on a database holding rows.
 *
 * Up copies the CoinGecko prices of the 22 built-in coins out of `exchange_rates`
 * and leaves every rate there; down takes the new tables away and leaves the
 * rates as they were. Invented rows only.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import * as entityIndex from '../../src/entities';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_crypto_any_coin_migration_${process.pid}`;

function scratchUrl(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

const ENTITIES = Object.values(entityIndex).filter(
  (value): value is Function => typeof value === 'function',
);

const THIS_MIGRATION = '1796254000000-AddCryptoAnyCoin.ts';

// Only the migrations up to and including this one, so whatever main adds later
// (even with the same timestamp) never runs here and the last one is this one.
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

describe('AddCryptoAnyCoin migration (real Postgres, with rows)', () => {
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

  const tableExists = async (table: string) =>
    (await dataSource.query(`SELECT to_regclass($1) AS t`, [`public.${table}`]))[0].t !== null;
  const columnExists = async (table: string, column: string) =>
    (
      await dataSource.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`,
        [table, column],
      )
    ).length > 0;
  const rates = () =>
    dataSource.query(
      `SELECT base_currency, target_currency, rate::text, rate_date::text, source
         FROM exchange_rates ORDER BY base_currency, rate_date`,
    );

  const undoAddCryptoAnyCoin = async () => {
    await dataSource.undoLastMigration();
    const [last] = await dataSource.query(`SELECT name FROM migrations ORDER BY id DESC LIMIT 1`);
    expect(last?.name).not.toMatch(/AddCryptoAnyCoin/);
  };

  it('copies the built-in coin prices, keeps every rate, and goes down and up again', async () => {
    // The state before the migration, with rows in it.
    await undoAddCryptoAnyCoin();
    expect(await tableExists('crypto_prices')).toBe(false);

    const workspaceId = randomUUID();
    await dataSource.query(`INSERT INTO workspaces (id, name, currency) VALUES ($1, 'W', 'USD')`, [
      workspaceId,
    ]);
    await dataSource.query(
      `INSERT INTO crypto_wallets (workspace_id, kind, chain_id, label, balances)
       VALUES ($1, 'exchange', 0, 'Binance', '[{"asset":"ZZQ","amount":"7"}]')`,
      [workspaceId],
    );
    await dataSource.query(
      `INSERT INTO exchange_rates (base_currency, target_currency, rate, rate_date, source) VALUES
        ('BTC', 'USD', 61000.5, '2026-03-01', 'coingecko'),
        ('PEPE', 'USD', 0.000012345678, '2026-03-01', 'coingecko'),
        ('ETH', 'EUR', 1800, '2026-03-01', 'coingecko'),
        ('GEL', 'USD', 0.37, '2026-03-01', 'currency-api'),
        ('ZZQ', 'USD', 3, '2026-03-01', 'coingecko'),
        ('EUR', 'USD', 1.08, '2026-03-01', 'currency-api')`,
    );
    const before = await rates();

    await dataSource.runMigrations();

    expect(
      await dataSource.query(
        `SELECT coingecko_id, price_date::text, usd::text FROM crypto_prices ORDER BY coingecko_id`,
      ),
    ).toEqual([
      { coingecko_id: 'bitcoin', price_date: '2026-03-01', usd: '61000.500000000000000000' },
      { coingecko_id: 'pepe', price_date: '2026-03-01', usd: '0.000012345678000000' },
    ]);
    expect(await rates()).toEqual(before);
    expect(await tableExists('workspace_coins')).toBe(true);
    expect(await columnExists('crypto_wallets', 'awaiting_coin')).toBe(true);

    // A workspace coin goes with its workspace.
    await dataSource.query(
      `INSERT INTO workspace_coins (workspace_id, ticker, coingecko_id, name)
       VALUES ($1, 'ZZQ', 'zzq-coin-one', 'Zzq One')`,
      [workspaceId],
    );
    await expect(
      dataSource.query(
        `INSERT INTO workspace_coins (workspace_id, ticker, coingecko_id, name)
         VALUES ($1, 'ZZQ', 'zzq-coin-two', 'Zzq Two')`,
        [workspaceId],
      ),
    ).rejects.toThrow(/UQ_workspace_coins_workspace_ticker/);

    await undoAddCryptoAnyCoin();

    expect(await tableExists('crypto_prices')).toBe(false);
    expect(await tableExists('workspace_coins')).toBe(false);
    expect(await columnExists('crypto_wallets', 'awaiting_coin')).toBe(false);
    expect(await rates()).toEqual(before);
    expect(
      (await dataSource.query(`SELECT balances FROM crypto_wallets WHERE workspace_id = $1`, [
        workspaceId,
      ]))[0].balances,
    ).toEqual([{ asset: 'ZZQ', amount: '7' }]);

    await dataSource.runMigrations();
    expect(await dataSource.query(`SELECT count(*)::int AS n FROM crypto_prices`)).toEqual([
      { n: 2 },
    ]);
    await dataSource.query(`DELETE FROM workspaces WHERE id = $1`, [workspaceId]);
  });
});
