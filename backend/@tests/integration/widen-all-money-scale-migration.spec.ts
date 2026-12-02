/**
 * Integration test — the migration that widens the rest of the money columns
 * to numeric(17,4), against a real Postgres (#1216).
 *
 * Up must keep every stored value as it is and every trigger as the database
 * defined it (the ledger's balance and immutability triggers on journal_lines,
 * the `verified_at` stamp on transactions); a third decimal then fits. Down
 * puts the old scale back.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, type QueryRunner } from 'typeorm';

import * as entityIndex from '../../src/entities';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_widen_money_${process.pid}`;

function scratchUrl(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

const ENTITIES = Object.values(entityIndex).filter(
  (value): value is Function => typeof value === 'function',
);

/** Loaded through Vite: TypeORM's glob loader would bypass the test transform. */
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

describe('WidenAllMoneyScale migration (real Postgres)', () => {
  vi.setConfig({ testTimeout: 600_000, hookTimeout: 600_000 });

  let dataSource: DataSource;
  let runner: QueryRunner;

  const typeOf = async (table: string, column: string) => {
    const [row] = await runner.query(
      `SELECT numeric_precision AS p, numeric_scale AS s FROM information_schema.columns
        WHERE table_name = $1 AND column_name = $2`,
      [table, column],
    );
    return `${row.p},${row.s}`;
  };
  const triggersOf = async (table: string): Promise<string[]> =>
    (
      await runner.query(
        `SELECT pg_get_triggerdef(oid) AS definition FROM pg_trigger
          WHERE tgrelid = $1::regclass AND NOT tgisinternal ORDER BY tgname`,
        [`"${table}"`],
      )
    ).map((row: { definition: string }) => row.definition);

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
    runner = dataSource.createQueryRunner();
    await runner.connect();
    // Rows without their parents: this test is about the column type, not the schema around it.
    await runner.query(`SET session_replication_role = replica`);
  });

  afterAll(async () => {
    await runner?.release();
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  it('keeps every stored value and every trigger, and lets a third decimal in', async () => {
    const ledgerTriggers = await triggersOf('journal_lines');
    const transactionTriggers = await triggersOf('transactions');
    expect(ledgerTriggers.length).toBeGreaterThan(0);
    expect(transactionTriggers.length).toBeGreaterThan(0);

    await dataSource.undoLastMigration();
    expect(await typeOf('journal_lines', 'debit')).toBe('15,2');
    expect(await typeOf('journal_lines', 'base_credit')).toBe('15,2');
    expect(await typeOf('goal_contributions', 'amount')).toBe('15,2');
    expect(await typeOf('receipts', 'tax_amount')).toBe('10,2');
    expect(await triggersOf('journal_lines')).toEqual(ledgerTriggers);

    const entryId = randomUUID();
    const accountId = randomUUID();
    await runner.query(
      `INSERT INTO "journal_lines" ("entry_id", "line_no", "account_id", "debit", "credit", "currency", "base_debit", "base_credit")
       VALUES ($1, 1, $2, 9999999999999.99, 0, 'USD', 1234.56, 0), ($1, 2, $2, 0, 0.01, 'USD', 0, 0.01)`,
      [entryId, accountId],
    );
    await runner.query(
      `INSERT INTO "goal_contributions" ("goal_id", "workspace_id", "amount", "contribution_date")
       VALUES ($1, $1, 0.1, '2026-01-01'), ($1, $1, 250, '2026-01-02')`,
      [randomUUID()],
    );

    await dataSource.runMigrations();

    expect(await typeOf('journal_lines', 'debit')).toBe('17,4');
    expect(await typeOf('journal_lines', 'base_credit')).toBe('17,4');
    expect(await typeOf('goal_contributions', 'amount')).toBe('17,4');
    expect(await typeOf('receipts', 'tax_amount')).toBe('17,4');
    expect(await typeOf('transactions', 'tax_amount')).toBe('17,4');
    expect(await triggersOf('journal_lines')).toEqual(ledgerTriggers);
    expect(await triggersOf('transactions')).toEqual(transactionTriggers);

    const lines = await runner.query(
      `SELECT "line_no", "debit"::text AS debit, "credit"::text AS credit, "base_debit"::text AS base_debit
         FROM "journal_lines" WHERE "entry_id" = $1 ORDER BY "line_no"`,
      [entryId],
    );
    expect(lines.map((line: Record<string, string>) => [line.debit, line.credit, line.base_debit])).toEqual([
      ['9999999999999.9900', '0.0000', '1234.5600'],
      ['0.0000', '0.0100', '0.0000'],
    ]);
    const contributions = await runner.query(
      `SELECT "amount"::text AS amount FROM "goal_contributions" ORDER BY "amount"`,
    );
    expect(contributions.map((row: { amount: string }) => row.amount)).toEqual(['0.1000', '250.0000']);

    // A KWD amount to the fils now fits: 12.345 is stored as it is.
    await runner.query(
      `INSERT INTO "goal_contributions" ("goal_id", "workspace_id", "amount", "contribution_date")
       VALUES ($1, $1, 12.345, '2026-01-03')`,
      [randomUUID()],
    );
    const [kwd] = await runner.query(
      `SELECT "amount"::text AS amount FROM "goal_contributions" WHERE "contribution_date" = '2026-01-03'`,
    );
    expect(kwd.amount).toBe('12.3450');
  });

  it('goes down and up again without changing a two-decimal value', async () => {
    await dataSource.undoLastMigration();
    expect(await typeOf('goal_contributions', 'amount')).toBe('15,2');
    // The one value with a third decimal rounds back to cents, as documented.
    const [rounded] = await runner.query(
      `SELECT "amount"::text AS amount FROM "goal_contributions" WHERE "contribution_date" = '2026-01-03'`,
    );
    expect(rounded.amount).toBe('12.35');
    const [kept] = await runner.query(
      `SELECT "amount"::text AS amount FROM "goal_contributions" WHERE "contribution_date" = '2026-01-02'`,
    );
    expect(kept.amount).toBe('250.00');

    await dataSource.runMigrations();
    expect(await typeOf('goal_contributions', 'amount')).toBe('17,4');
  });
});
