import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { loadDayConverter } from '../../src/modules/exchange-rates/day-converter';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A foreign-currency row, as the drawer shows it: what it is worth in the workspace currency at
 * its own day's rate, the rate the totals use.
 */
describe('Transaction home value (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let rates: ExchangeRatesService;
  const email = `home-value-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let categoryId: string;
  const FOREIGN = 'ZZQ';
  const NO_RATE = 'ZZM';
  const DAY = '2026-12-03';

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  async function book(amount: number, currency: string): Promise<string> {
    const statement = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', currency)
      .field('merchant', `Example Client ${currency}`)
      .field('categoryId', categoryId)
      .field('date', DAY)
      .expect(201);
    const listed = await as(
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return listed.body.data[0].id as string;
  }
  const homeValue = (id: string) =>
    as(request(server()).get(`/transactions/${id}/home-value`)).expect(200);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    rates = moduleFixture.get(ExchangeRatesService, { strict: false });
    owner = await registerAccount(app, email, 'Home Value');
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    categoryId = categories.body[0].id;
    await as(request(server()).post('/exchange-rates/manual'))
      .send({ from: FOREIGN, to: 'USD', rate: 1.3671, date: DAY })
      .expect(201);
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it("values the row at its own day's rate", async () => {
    const id = await book(2400, FOREIGN);

    const { body } = await homeValue(id);

    expect(body.value).toEqual({
      currency: 'USD',
      from: FOREIGN,
      day: DAY,
      amount: 3281.04,
      rate: 1.3671,
    });
  });

  it('is the figure every total converts that row to', async () => {
    const id = await book(100, FOREIGN);
    const { body } = await homeValue(id);

    // The converter the dashboard, reports and budgets share, asked for the same row.
    const convert = await loadDayConverter(
      rates,
      'USD',
      [{ currency: FOREIGN, day: DAY }],
      owner.workspaceId,
    );

    expect(body.value.amount).toBe(convert(100, FOREIGN, DAY));
    expect(body.value.rate).toBe(convert(1, FOREIGN, DAY));
  });

  it('says nothing for a row in the workspace currency', async () => {
    const id = await book(15, 'USD');

    expect((await homeValue(id)).body).toEqual({ value: null });
  });

  it('names the day with no rate and gives no figure', async () => {
    const id = await book(50, NO_RATE);

    const { body } = await homeValue(id);

    expect(body.value).toEqual({
      currency: 'USD',
      from: NO_RATE,
      day: DAY,
      amount: null,
      rate: null,
      missing: [{ currency: NO_RATE, firstDay: DAY }],
    });
  });

  it("does not show another workspace's row", async () => {
    const id = await book(10, FOREIGN);
    const other = await registerAccount(app, `home-value-other-${Date.now()}@example.com`, 'Other');

    await request(server())
      .get(`/transactions/${id}/home-value`)
      .set('Authorization', `Bearer ${other.token}`)
      .set('x-workspace-id', other.workspaceId)
      .expect(404);
    await deleteUserByEmail(dataSource, other.email);
  });
});
