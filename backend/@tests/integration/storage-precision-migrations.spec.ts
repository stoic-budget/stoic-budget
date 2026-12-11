/**
 * Integration test: the plan D storage-precision migrations, against a real Postgres.
 *
 * Each migration is run `down` and `up` directly on a query runner, so the tests do not depend
 * on the order the migrations landed in. Existing values must come through unchanged; the new
 * scale must hold what the old one rounded.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, type QueryRunner } from 'typeorm';

import * as entityIndex from '../../src/entities';
import { AddAmountForeignCurrency1796250300000 } from '../../src/migrations/1796250300000-AddAmountForeignCurrency';
import { WidenExchangeRateScale1796250100000 } from '../../src/migrations/1796250100000-WidenExchangeRateScale';
import { WidenJournalLineFxRate1796250400000 } from '../../src/migrations/1796250400000-WidenJournalLineFxRate';
import { WidenSnapshotAndEntryScale1796250200000 } from '../../src/migrations/1796250200000-WidenSnapshotAndEntryScale';
import { WidenTaxRateScale1796250000000 } from '../../src/migrations/1796250000000-WidenTaxRateScale';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_storage_precision_${process.pid}`;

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

describe('storage precision migrations (real Postgres)', () => {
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

  /** A row of `table` with every required column filled in, then `overrides`. */
  const insertRow = async (table: string, overrides: Record<string, unknown>) => {
    const required: Array<{ column_name: string; data_type: string; udt_name: string }> =
      await runner.query(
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
  const text = async (table: string, column: string, id: string): Promise<string> => {
    const [row] = await runner.query(`SELECT "${column}"::text AS v FROM "${table}" WHERE id = $1`, [
      id,
    ]);
    return row.v;
  };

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
    // Rows without their parents: these tests are about the column type, not the schema around it.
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

  describe('D1 tax rates', () => {
    it('keeps stored rates through down/up and stores 7.55 and 8.255 exactly', async () => {
      const migration = new WidenTaxRateScale1796250000000();
      await migration.down(runner);
      expect(await typeOf('tax_rates', 'rate')).toBe('5,2');
      expect(await typeOf('tax_jurisdiction_rates', 'rate')).toBe('5,2');
      const existing = await insertRow('tax_rates', { rate: 17 });
      const existingJurisdiction = await insertRow('tax_jurisdiction_rates', { rate: 12.5 });

      await migration.up(runner);
      expect(await typeOf('tax_rates', 'rate')).toBe('9,4');
      expect(await typeOf('tax_jurisdiction_rates', 'rate')).toBe('9,4');
      expect(await text('tax_rates', 'rate', existing)).toBe('17.0000');
      expect(await text('tax_jurisdiction_rates', 'rate', existingJurisdiction)).toBe('12.5000');

      const precise = await insertRow('tax_rates', { rate: 7.55 });
      const finer = await insertRow('tax_jurisdiction_rates', { rate: 8.255 });
      expect(await text('tax_rates', 'rate', precise)).toBe('7.5500');
      expect(await text('tax_jurisdiction_rates', 'rate', finer)).toBe('8.2550');

      // Up again changes nothing (the statement is repeatable).
      await migration.up(runner);
      expect(await text('tax_jurisdiction_rates', 'rate', finer)).toBe('8.2550');

      // Down rounds a third decimal to two, as documented; whole and two-decimal rates survive.
      await migration.down(runner);
      expect(await text('tax_rates', 'rate', existing)).toBe('17.00');
      expect(await text('tax_rates', 'rate', precise)).toBe('7.55');
      expect(await text('tax_jurisdiction_rates', 'rate', finer)).toBe('8.26');
      await migration.up(runner);
    });
  });

  describe('D2 exchange rates', () => {
    it('keeps stored rates, fees and triggers in one transactions rewrite, and stores 0.000012345 exactly', async () => {
      const migration = new WidenExchangeRateScale1796250100000();
      const fileOf = async () =>
        (await runner.query(`SELECT relfilenode::text AS f FROM pg_class WHERE relname = 'transactions'`))[0].f;
      const enabledOf = async () =>
        (
          await runner.query(
            `SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = 'transactions'::regclass AND NOT tgisinternal ORDER BY tgname`,
          )
        ).map((r: { tgname: string; tgenabled: string }) => `${r.tgname}:${r.tgenabled}`);
      // A disabled trigger stays disabled through the retype (the migration never touches triggers).
      await runner.query(`ALTER TABLE transactions DISABLE TRIGGER transactions_stamp_verified_at`);
      const enabledBefore = await enabledOf();
      expect(enabledBefore).toContain('transactions_stamp_verified_at:D');
      const fileBefore = await fileOf();
      const transactionTriggers = (
        await runner.query(
          `SELECT pg_get_triggerdef(oid) AS d FROM pg_trigger WHERE tgrelid = 'transactions'::regclass AND NOT tgisinternal ORDER BY tgname`,
        )
      ).map((row: { d: string }) => row.d);
      expect(transactionTriggers.length).toBeGreaterThan(0);

      await migration.down(runner);
      expect(await typeOf('exchange_rates', 'rate')).toBe('18,8');
      expect(await typeOf('workspace_exchange_rates', 'rate')).toBe('18,8');
      expect(await typeOf('transactions', 'exchange_rate')).toBe('10,4');
      expect(await typeOf('transactions', 'crypto_fee_fiat')).toBe('15,2');
      const provider = await insertRow('exchange_rates', { rate: 1.085 });
      const manual = await insertRow('workspace_exchange_rates', { rate: 0.0067 });
      const row = await insertRow('transactions', { exchange_rate: 3.6725, crypto_fee_fiat: 0.1 });

      await migration.up(runner);
      expect(await typeOf('exchange_rates', 'rate')).toBe('22,12');
      expect(await typeOf('workspace_exchange_rates', 'rate')).toBe('22,12');
      expect(await typeOf('transactions', 'exchange_rate')).toBe('22,12');
      expect(await text('exchange_rates', 'rate', provider)).toBe('1.085000000000');
      expect(await text('workspace_exchange_rates', 'rate', manual)).toBe('0.006700000000');
      expect(await text('transactions', 'exchange_rate', row)).toBe('3.672500000000');
      expect(await typeOf('transactions', 'crypto_fee_fiat')).toBe('17,4');
      expect(await text('transactions', 'crypto_fee_fiat', row)).toBe('0.1000');
      const triggersAfter = (
        await runner.query(
          `SELECT pg_get_triggerdef(oid) AS d FROM pg_trigger WHERE tgrelid = 'transactions'::regclass AND NOT tgisinternal ORDER BY tgname`,
        )
      ).map((r: { d: string }) => r.d);
      expect(triggersAfter).toEqual(transactionTriggers);
      expect(await enabledOf()).toEqual(enabledBefore);
      // The up rewrote the table (a new file), once for both columns, not once per column.
      expect(await fileOf()).not.toBe(fileBefore);
      await runner.query(`ALTER TABLE transactions ENABLE TRIGGER transactions_stamp_verified_at`);

      const tiny = await insertRow('exchange_rates', { rate: 0.000012345, rate_date: '2026-01-02' });
      const tinyManual = await insertRow('workspace_exchange_rates', { rate: 0.000012345 });
      const tinyRow = await insertRow('transactions', { exchange_rate: 0.000012345 });
      expect(await text('exchange_rates', 'rate', tiny)).toBe('0.000012345000');
      expect(await text('workspace_exchange_rates', 'rate', tinyManual)).toBe('0.000012345000');
      expect(await text('transactions', 'exchange_rate', tinyRow)).toBe('0.000012345000');

      // Up again changes nothing; down rounds to the old scale, as documented, but refuses a rate
      // that is not zero and would become 0.0000 (0.000012345 on a transaction), changing nothing.
      await migration.up(runner);
      expect(await text('exchange_rates', 'rate', tiny)).toBe('0.000012345000');
      await expect(migration.down(runner)).rejects.toThrow(/transactions\.exchange_rate.*1 rate/);
      expect(await typeOf('transactions', 'exchange_rate')).toBe('22,12');
      expect(await text('transactions', 'exchange_rate', tinyRow)).toBe('0.000012345000');
      await runner.query(`DELETE FROM transactions WHERE id = $1`, [tinyRow]);
      await migration.down(runner);
      expect(await text('exchange_rates', 'rate', tiny)).toBe('0.00001235');
      expect(await text('exchange_rates', 'rate', provider)).toBe('1.08500000');
      expect(await text('transactions', 'exchange_rate', row)).toBe('3.6725');
      expect(await text('transactions', 'crypto_fee_fiat', row)).toBe('0.10');
      await migration.up(runner);

      // The provider table and manual rates have the same guard at eight decimals.
      for (const [table, extra] of [
        ['exchange_rates', { rate_date: '2026-01-03' }],
        ['workspace_exchange_rates', {}],
      ] as const) {
        const id = await insertRow(table, { rate: 0.000000001, ...extra });
        await expect(migration.down(runner)).rejects.toThrow(new RegExp(`${table}\\.rate`));
        expect(await typeOf(table, 'rate')).toBe('22,12');
        await runner.query(`DELETE FROM "${table}" WHERE id = $1`, [id]);
      }
    });
  });

  describe('D3 snapshots and data entries', () => {
    it('keeps stored amounts, and stores a third decimal', async () => {
      const migration = new WidenSnapshotAndEntryScale1796250200000();
      const fileOf = async () =>
        (await runner.query(`SELECT relfilenode::text AS f FROM pg_class WHERE relname = 'transactions'`))[0].f;
      const transactionsFile = await fileOf();

      await migration.down(runner);
      expect(await typeOf('balance_snapshots', 'amount')).toBe('15,2');
      expect(await typeOf('data_entries', 'amount')).toBe('15,2');
      const snapshot = await insertRow('balance_snapshots', { amount: 1234.56 });
      const entry = await insertRow('data_entries', { amount: 9999999999999.99 });

      await migration.up(runner);
      expect(await typeOf('balance_snapshots', 'amount')).toBe('17,4');
      expect(await typeOf('data_entries', 'amount')).toBe('17,4');
      expect(await text('balance_snapshots', 'amount', snapshot)).toBe('1234.5600');
      expect(await text('data_entries', 'amount', entry)).toBe('9999999999999.9900');
      // This migration leaves the big table alone.
      expect(await fileOf()).toBe(transactionsFile);

      const kwd = await insertRow('balance_snapshots', { amount: 12.345 });
      expect(await text('balance_snapshots', 'amount', kwd)).toBe('12.3450');

      // Up again changes nothing; down rounds to cents, as documented.
      await migration.up(runner);
      expect(await text('balance_snapshots', 'amount', kwd)).toBe('12.3450');
      await migration.down(runner);
      expect(await text('balance_snapshots', 'amount', kwd)).toBe('12.35');
      expect(await text('balance_snapshots', 'amount', snapshot)).toBe('1234.56');
      expect(await text('data_entries', 'amount', entry)).toBe('9999999999999.99');
      await migration.up(runner);
    });
  });

  describe('D4 amount_foreign_currency', () => {
    it('adds a nullable column, leaves existing rows unknown, and goes down and up again', async () => {
      const migration = new AddAmountForeignCurrency1796250300000();
      const columnOf = async () =>
        runner.query(
          `SELECT is_nullable AS nullable, column_default AS def FROM information_schema.columns
            WHERE table_name = 'transactions' AND column_name = 'amount_foreign_currency'`,
        );

      await migration.down(runner);
      expect(await columnOf()).toEqual([]);
      const before = await insertRow('transactions', { amount_foreign: 90, currency: 'USD' });

      await migration.up(runner);
      expect(await columnOf()).toEqual([{ nullable: 'YES', def: null }]);
      // Existing rows are unknown, not the row's currency and not a guess.
      expect(await text('transactions', 'amount_foreign_currency', before)).toBeNull();
      const after = await insertRow('transactions', { amount_foreign: 90, amount_foreign_currency: 'EUR' });
      expect(await text('transactions', 'amount_foreign_currency', after)).toBe('EUR');

      // Up again changes nothing (IF NOT EXISTS); the row keeps its value.
      await migration.up(runner);
      expect(await text('transactions', 'amount_foreign_currency', after)).toBe('EUR');
      await migration.down(runner);
      await migration.down(runner);
      expect(await columnOf()).toEqual([]);
      expect(await text('transactions', 'amount_foreign', before)).toBe('90.0000');
      await migration.up(runner);
    });
  });

  describe('D5 journal line fx rate', () => {
    it('keeps booked rates and stores twelve decimals', async () => {
      const migration = new WidenJournalLineFxRate1796250400000();
      const triggersOf = async () =>
        (
          await runner.query(
            `SELECT tgname || ':' || tgenabled::text AS d FROM pg_trigger WHERE tgrelid = 'journal_lines'::regclass AND NOT tgisinternal ORDER BY tgname`,
          )
        ).map((row: { d: string }) => row.d);
      const triggers = await triggersOf();
      expect(triggers.length).toBeGreaterThan(0);

      await migration.down(runner);
      expect(await typeOf('journal_lines', 'fx_rate')).toBe('18,8');
      const line = await insertRow('journal_lines', { fx_rate: 0.9137, debit: 10, base_debit: 9.1 });

      await migration.up(runner);
      expect(await typeOf('journal_lines', 'fx_rate')).toBe('22,12');
      expect(await text('journal_lines', 'fx_rate', line)).toBe('0.913700000000');
      expect(await text('journal_lines', 'base_debit', line)).toBe('9.1000');
      expect(await triggersOf()).toEqual(triggers);

      const tiny = await insertRow('journal_lines', { fx_rate: 0.000012345678, debit: 10, base_debit: 1 });
      const under = await insertRow('journal_lines', { fx_rate: 0.000000002, debit: 10, base_debit: 1 });
      expect(await text('journal_lines', 'fx_rate', tiny)).toBe('0.000012345678');
      expect(await text('journal_lines', 'fx_rate', under)).toBe('0.000000002000');

      // Down refuses a rate the old column would round to zero (the positive check), changing nothing.
      await expect(migration.down(runner)).rejects.toThrow();
      expect(await typeOf('journal_lines', 'fx_rate')).toBe('22,12');
      await runner.query(`DELETE FROM journal_lines WHERE id = $1`, [under]);
      await migration.down(runner);
      expect(await text('journal_lines', 'fx_rate', tiny)).toBe('0.00001235');
      expect(await text('journal_lines', 'fx_rate', line)).toBe('0.91370000');
      await migration.up(runner);
    });
  });
});
