vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource, type QueryRunner } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { CustomTableRateRecalcScheduler } from '../../src/modules/custom-tables/custom-table-rate-recalc.scheduler';
import { FormulaRecalcService } from '../../src/modules/custom-tables/formula-recalc.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * The formula recalc and the daily rate job (#648) may hold no connection
 * idle while their work asks the pool for another: with every connection but
 * one taken, they must still finish, not wait for good.
 */
describe('Custom-table recalc on a busy pool (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `ct-recalc-pool-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let tableId: string;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  /** Runs `work` while all pool connections but one are held. */
  async function onBusyPool(work: () => Promise<unknown>): Promise<string> {
    const poolSize =
      (dataSource.driver as unknown as { master: { options: { max?: number } } }).master.options
        .max ?? 10;
    const held: QueryRunner[] = [];
    try {
      for (let index = 0; index < poolSize - 1; index += 1) {
        const runner = dataSource.createQueryRunner();
        await runner.connect();
        held.push(runner);
      }
      return await Promise.race([
        work().then(() => 'done'),
        new Promise<string>(resolve => setTimeout(() => resolve('stuck'), 5_000)),
      ]);
    } finally {
      await Promise.all(held.map(runner => runner.release()));
    }
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Member One');

    const table = await as(request(server()).post('/custom-tables'))
      .send({ name: 'ACME transfers' })
      .expect(201);
    tableId = table.body.id;
    const column = async (title: string, type: string, config?: object) =>
      (
        await as(request(server()).post(`/custom-tables/${tableId}/columns`))
          .send({ title, type, ...(config ? { config } : {}) })
          .expect(201)
      ).body.key as string;
    const amount = await column('Amount', 'currency');
    const code = await column('Currency', 'text');
    // As a table from transactions has them: each row in its own currency.
    for (const [key, field] of [
      [amount, 'amount'],
      [code, 'currency'],
    ]) {
      await dataSource.query(
        `UPDATE custom_table_columns SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('source', jsonb_build_object('kind', 'app_field', 'field', $1::text))
          WHERE table_id = $2 AND key = $3`,
        [field, tableId, key],
      );
    }
    await column('Running', 'formula', { expression: `RUNNING_SUM([${amount}])` });
    // Today's rates stored, so nothing is fetched.
    const [{ currency }] = await dataSource.query('SELECT currency FROM workspaces WHERE id = $1', [
      owner.workspaceId,
    ]);
    for (const [base, rate] of [
      ['XTA', 2],
      ['XTB', 0.5],
    ] as const) {
      await dataSource.query(
        `INSERT INTO exchange_rates (base_currency, target_currency, rate, rate_date, source)
         VALUES ($1, $2, $3, $4, 'e2e-recalc-pool')
         ON CONFLICT (base_currency, target_currency, rate_date) DO UPDATE SET rate = $3`,
        [base, currency, rate, new Date().toISOString().slice(0, 10)],
      );
    }
    for (const [value, currency] of [
      [100, 'XTA'],
      [50, 'XTB'],
    ]) {
      await as(request(server()).post(`/custom-tables/${tableId}/rows`))
        .send({ data: { [amount]: value, [code]: currency } })
        .expect(201);
    }
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
      await dataSource.query("DELETE FROM exchange_rates WHERE source = 'e2e-recalc-pool'");
    }
    await app.close();
  });

  it('recalculates a table with one connection left in the pool', async () => {
    const recalc = app.get(FormulaRecalcService);

    expect(await onBusyPool(() => recalc.recalcTable(tableId, { rateOnly: true }))).toBe('done');
  });

  it('runs the daily rate job with one connection left in the pool', async () => {
    // Stale: yesterday's stamp, so the job recalculates the table.
    await dataSource.query(
      `UPDATE custom_tables SET view_settings = jsonb_set(COALESCE(view_settings, '{}'::jsonb), '{convertedAt}', $1::jsonb) WHERE id = $2`,
      [JSON.stringify({ mixed: true, currency: 'XXX', date: '2000-01-01' }), tableId],
    );
    const job = app.get(CustomTableRateRecalcScheduler);

    expect(await onBusyPool(() => job.recalcStaleTables(owner.workspaceId))).toBe('done');
    const [{ stamp }] = await dataSource.query(
      `SELECT view_settings -> 'convertedAt' AS stamp FROM custom_tables WHERE id = $1`,
      [tableId],
    );
    expect(stamp.date).toBe(new Date().toISOString().slice(0, 10));
  });
});
