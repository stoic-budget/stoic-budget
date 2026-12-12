vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { GAP_CODE_KEYS } from '../../src/common/utils/gap-log';
import { deleteUserByEmail, e2eTestingModule } from './helpers/e2e-app';
import {
  BASE,
  type MoneyFixture,
  seedMoneyFixture,
  stubRateProviders,
  UNRATED,
  UNRATED_MONTH,
} from './helpers/money-fixture';

/** Every object under `value` that names `UNRATED`, with the gaps it carries. */
const naming = (value: unknown): Array<{ missing?: unknown }> => {
  if (Array.isArray(value)) return value.flatMap(naming);
  if (typeof value !== 'object' || value === null) return [];
  const record = value as Record<string, unknown>;
  const names = GAP_CODE_KEYS.some(key =>
    JSON.stringify(record[key] ?? []).includes(`"${UNRATED}"`),
  );
  return [...(names ? [record] : []), ...Object.values(record).flatMap(naming)];
};

/** A response that names a currency without a rate says from which day one is needed. */
describe('Missing rates carry their first day (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let money: MoneyFixture;
  const email = `gap-days-${Date.now()}@example.com`;

  beforeAll(async () => {
    stubRateProviders();
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    money = await seedMoneyFixture(app, dataSource, email);
  });

  afterAll(async () => {
    await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it.each([
    `/dashboard/trends?month=${UNRATED_MONTH}`,
    `/dashboard/cash-flow?month=${UNRATED_MONTH}`,
    '/reports/statements/summary?days=365',
    '/reports/top-categories?dateFrom=2020-01-01&dateTo=2030-01-01',
    '/reports/spend-over-time?dateFrom=2020-01-01&dateTo=2030-01-01&groupBy=month',
    '/categories/{travel}/summary',
  ])('%s', async url => {
    const body = await money.get(url.replace('{travel}', money.categories.travel));
    const found = naming(body);

    expect(found.length).toBeGreaterThan(0);
    for (const record of found) {
      expect(record.missing).toContainEqual({
        currency: UNRATED,
        firstDay: expect.stringMatching(new RegExp(`^${UNRATED_MONTH}-`)),
      });
    }
  });
});

/** Custom-table figures are cached: the second answer has no lookup behind it, only the cache. */
describe('Missing rates of a custom table survive its cache (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let money: MoneyFixture;
  let tableId: string;
  let amount: string;
  let shop: string;
  const email = `gap-cache-${Date.now()}@example.com`;

  beforeAll(async () => {
    stubRateProviders();
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    money = await seedMoneyFixture(app, dataSource, email);

    tableId = (await money.post('/custom-tables', { name: 'ACME transfers' })).id;
    const column = async (title: string, type: string) =>
      (await money.post(`/custom-tables/${tableId}/columns`, { title, type })).key as string;
    amount = await column('Amount', 'currency');
    const code = await column('Currency', 'text');
    shop = await column('Shop', 'text');
    // As a table made from transactions has them: each row in its own currency.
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
    await money.post(`/custom-tables/${tableId}/rows`, {
      data: { [amount]: 100, [code]: UNRATED, [shop]: 'ACME Store' },
    });
    await money.post(`/custom-tables/${tableId}/rows`, {
      data: { [amount]: 5, [code]: BASE, [shop]: 'ACME Store' },
    });
  });

  afterAll(async () => {
    await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  const aggs = () => encodeURIComponent(JSON.stringify([{ col: amount, fn: 'sum' }]));

  it.each([
    ['aggregates', () => `/custom-tables/${tableId}/aggregates?aggs=${aggs()}`],
    ['groups', () => `/custom-tables/${tableId}/groups?groupBy=${shop}&aggs=${aggs()}`],
    ['summaries', () => `/custom-tables/${tableId}/summaries`],
    ['money total', () => `/custom-tables/${tableId}/money-total`],
  ])('%s, asked twice', async (name, url) => {
    if (name === 'summaries') {
      await money
        .as(request(app.getHttpServer()).patch(`/custom-tables/${tableId}/view-settings/summaries`))
        .send({ summaries: [{ title: 'Sum', expression: 'SUM([Amount])' }] })
        .expect(200);
    }
    const first = await money.get(url());
    const second = await money.get(url());

    expect(naming(second).length).toBeGreaterThan(0);
    for (const record of naming(second)) {
      expect(record.missing).toContainEqual(expect.objectContaining({ currency: UNRATED }));
    }
    expect(second).toEqual(first);
  });
});
