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
});
