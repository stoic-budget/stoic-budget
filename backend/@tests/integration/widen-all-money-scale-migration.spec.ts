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

/**
 * Loaded through Vite: TypeORM's glob loader would bypass the test transform. Stops at the
 * migration under test: "undo the last one" must keep meaning it when a later one lands.
 */
function loadMigrations(): Function[] {
  const modules = import.meta.glob<Record<string, unknown>>('../../src/migrations/*.ts', {
    eager: true,
  });
  return Object.keys(modules)
    .sort()
    .filter(file => file.split('/').pop()! <= '1796223600731-WidenAllMoneyScale.ts')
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

  /** A row of `table` with every required column filled in, then `overrides`. */
  const insertRow = async (table: string, overrides: Record<string, unknown>) => {
    const required: Array<{ column_name: string; data_type: string; udt_name: string }> = await runner.query(
      `SELECT column_name, data_type, udt_name FROM information_schema.columns
        WHERE table_name = $1 AND is_nullable = 'NO' AND column_default IS NULL`,
      [table],
    );
    const values: Record<string, unknown> = {};
    for (const { column_name: name, data_type: type, udt_name: udt } of required) {
      if (type === 'USER-DEFINED') {
        const [label] = await runner.query(
          `SELECT enumlabel FROM pg_enum WHERE enumtypid = $1::regtype ORDER BY enumsortorder LIMIT 1`,
          [`"${udt}"`],
        );
        values[name] = label.enumlabel;
      } else if (type === 'uuid') values[name] = randomUUID();
      else if (type.startsWith('timestamp')) values[name] = new Date();
      else if (type === 'date') values[name] = '2026-01-01';
      else if (type === 'boolean') values[name] = false;
      else if (type === 'jsonb' || type === 'json') values[name] = '{}';
      else if (['integer', 'bigint', 'smallint', 'numeric'].includes(type)) values[name] = 0;
      else values[name] = 'x';
    }
    Object.assign(values, overrides);
    values.id ??= randomUUID();
    const columns = Object.keys(values);
    await runner.query(
      `INSERT INTO "${table}" (${columns.map(c => `"${c}"`).join(', ')})
       VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
      Object.values(values),
    );
    return values.id as string;
  };
  /** A transaction in `currency` (of `workspaceId`, when given), not waiting for the ledger. */
  const insertTransaction = async (currency: string, workspaceId?: string) => {
    const id = await insertRow('transactions', {
      currency,
      amount: 12.34,
      ...(workspaceId ? { workspace_id: workspaceId } : {}),
    });
    await runner.query(`UPDATE "transactions" SET "ledger_dirty" = false WHERE "id" = $1`, [id]);
    return id;
  };
  const stateOf = async (ids: string[]) =>
    new Map<string, Record<string, unknown>>(
      (
        await runner.query(
          `SELECT "id", "ledger_dirty", "amount"::text AS amount, "verified_at", "return_changed_at", "updated_at"
             FROM "transactions" WHERE "id" = ANY($1)`,
          [ids],
        )
      ).map((row: { id: string }) => [row.id, row]),
    );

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

    // A KWD-base ledger books a USD row in fils too: it is re-booked as well.
    const plain = await insertRow('workspaces', {});
    const kwdBase = await insertRow('workspaces', { ledger_base_currency: 'KWD' });
    const usdBase = await insertRow('workspaces', { ledger_base_currency: 'USD' });
    const rows = {
      kwd: await insertTransaction('KWD', plain),
      tnd: await insertTransaction('tnd', plain),
      usd: await insertTransaction('USD', plain),
      eur: await insertTransaction('EUR', plain),
      jpy: await insertTransaction('JPY', plain),
      usdInKwdBase: await insertTransaction('USD', kwdBase),
      usdInUsdBase: await insertTransaction('USD', usdBase),
    };
    const ids = Object.values(rows);
    const before = await stateOf(ids);

    await dataSource.runMigrations();

    const after = await stateOf(ids);
    const dirtyOf = (id: string) => after.get(id)?.ledger_dirty;
    expect([rows.kwd, rows.tnd, rows.usdInKwdBase].map(dirtyOf)).toEqual([true, true, true]);
    expect([rows.usd, rows.eur, rows.jpy, rows.usdInUsdBase].map(dirtyOf)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    // Only the flag moves: no value, no return stamp, no updated_at.
    for (const id of ids) {
      for (const column of ['amount', 'verified_at', 'return_changed_at', 'updated_at']) {
        expect(after.get(id)?.[column]).toEqual(before.get(id)?.[column]);
      }
    }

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

    // Up again is idempotent: wide-currency rows are flagged once more, the others stay clean.
    await runner.query(`UPDATE "transactions" SET "ledger_dirty" = false`);
    await dataSource.runMigrations();
    expect(await typeOf('goal_contributions', 'amount')).toBe('17,4');
    const flagged = await runner.query(
      `SELECT "currency", "ledger_dirty" FROM "transactions" ORDER BY "currency", "id"`,
    );
    const wide = flagged.filter((row: { currency: string }) => /^(KWD|tnd)$/.test(row.currency));
    const narrow = flagged.filter((row: { currency: string }) => /^(EUR|JPY)$/.test(row.currency));
    expect(wide.every((row: { ledger_dirty: boolean }) => row.ledger_dirty)).toBe(true);
    expect(narrow.some((row: { ledger_dirty: boolean }) => row.ledger_dirty)).toBe(false);
  });
});
