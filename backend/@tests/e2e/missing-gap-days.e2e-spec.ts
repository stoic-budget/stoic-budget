vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { GAP_CODE_KEYS } from '../../src/common/utils/gap-log';
import { deleteUserByEmail, e2eTestingModule } from './helpers/e2e-app';
import {
  type MoneyFixture,
  seedMoneyFixture,
  stubRateProviders,
  UNRATED,
  UNRATED_MONTH,
} from './helpers/money-fixture';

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
