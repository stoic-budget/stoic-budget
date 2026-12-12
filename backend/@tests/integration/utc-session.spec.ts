/**
 * Node runs in UTC; the columns are `timestamp` without zone, and some are filled by `now()` in
 * the database. Every connection the app opens must therefore keep its session in UTC, whatever
 * zone the database is set to.
 */
import type { ConfigService } from '@nestjs/config';
import { Client } from 'pg';
import { DataSource, type DataSourceOptions } from 'typeorm';

import { getDatabaseConfig } from '../../src/config/database.config';
import { withUtcSession } from '../../src/common/utils/utc-process';
import { AppDataSource } from '../../src/data-source';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_utc_session_${process.pid}`;

const scratch = new URL(BASE_URL);
scratch.pathname = `/${SCRATCH_DB}`;
const url = scratch.toString();

async function onServer(sql: string): Promise<void> {
  const admin = new Client({ connectionString: BASE_URL });
  await admin.connect();
  try {
    await admin.query(sql);
  } finally {
    await admin.end();
  }
}

/** The connection options of the app and of the CLI, pointed at the scratch database. */
const connections: [string, (at: string) => DataSourceOptions][] = [
  [
    'the app',
    at =>
      ({
        ...getDatabaseConfig({
          get: (key: string) => (key === 'DATABASE_URL' ? at : undefined),
        } as unknown as ConfigService),
        migrations: [],
        migrationsRun: false,
      }) as DataSourceOptions,
  ],
  [
    'migrations and scripts',
    at =>
      ({
        ...AppDataSource.options,
        url: withUtcSession(at),
        entities: [],
        migrations: [],
      }) as DataSourceOptions,
  ],
];

describe('database sessions run in UTC', () => {
  beforeAll(async () => {
    await onServer(`CREATE DATABASE ${SCRATCH_DB}`);
    await onServer(`ALTER DATABASE ${SCRATCH_DB} SET timezone = 'America/New_York'`);
  });

  afterAll(async () => {
    await onServer(`DROP DATABASE IF EXISTS ${SCRATCH_DB} WITH (FORCE)`);
  });

  it.each(connections)('for %s, on a database in another zone', async (_name, options) => {
    const dataSource = new DataSource(options(url));
    await dataSource.initialize();
    try {
      const [row] = await dataSource.query(
        `SELECT current_setting('TimeZone') AS zone, now()::timestamp(0)::text AS wall`,
      );
      expect(row.zone).toBe('UTC');
      const drift = Date.parse(`${row.wall.replace(' ', 'T')}Z`) - Date.now();
      expect(Math.abs(drift)).toBeLessThan(60_000);
    } finally {
      await dataSource.destroy();
    }
  });

  it.each(connections)(
    'for %s, whatever options the DATABASE_URL carries',
    async (_name, options) => {
      const withOptions = `${url}?options=${encodeURIComponent('-c timezone=Asia/Tokyo')}`;
      const dataSource = new DataSource(options(withOptions));
      await dataSource.initialize();
      try {
        const [row] = await dataSource.query(`SELECT current_setting('TimeZone') AS zone`);
        expect(row.zone).toBe('UTC');
      } finally {
        await dataSource.destroy();
      }
    },
  );
});
