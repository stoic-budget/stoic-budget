import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * The dashboard's "left to spend" over the current month (#658): every budget
 * counts, a yearly one by its days in the month; each day's money is planned
 * once, each row spent once. Another workspace's rows never. Each test has a
 * workspace of its own.
 */
describe('Left to spend (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails: string[] = [];

  const server = () => app.getHttpServer();
  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const today = () => new Date().toISOString().slice(0, 10);
  const month = () => today().slice(0, 7);
  const daysInMonth = () => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  };
  const round2 = (value: number) => Math.round(value * 100) / 100;

  const account = async (name: string) => {
    const email = `left-${name}-${stamp}@example.com`;
    emails.push(email);
    return registerAccount(app, email, 'Member One');
  };
  const category = async (owner: E2eAccount, name: string, parentId?: string) =>
    (
      await as(owner, request(server()).post('/categories'))
        .send({ name: `${name} ${stamp}`, type: 'expense', ...(parentId ? { parentId } : {}) })
        .expect(201)
    ).body.id as string;
  const budget = (
    owner: E2eAccount,
    name: string,
    categoryId: string,
    periodType: string,
    limitAmount: number,
    extra: Record<string, string> = {},
  ) =>
    as(owner, request(server()).post('/budgets'))
      .send({ name, categoryId, limitAmount, periodType, currency: 'USD', ...extra })
      .expect(201);
  const expense = (
    owner: E2eAccount,
    categoryId: string,
    amount: number,
    merchant: string,
    currency = 'USD',
  ) =>
    as(owner, request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', currency)
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', today())
      .expect(201);
  const leftFor = async (owner: E2eAccount) =>
    (await as(owner, request(server()).get('/budgets/left-to-spend')).query({ month: month() }).expect(200))
      .body;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of emails) await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('counts every budget by its days in the month, and each row once', async () => {
    const owner = await account('every');
    const other = await account('other');
    const food = await category(owner, 'Food');
    const groceries = await category(owner, 'Groceries', food);
    const insurance = await category(owner, 'Insurance');
    await budget(owner, 'Food', food, 'monthly', 800);
    await budget(owner, 'Groceries', groceries, 'monthly', 500);
    await budget(owner, 'Insurance', insurance, 'annual', 3650);
    await expense(owner, groceries, 200, 'ACME Store - Bread');
    await expense(owner, insurance, 100, 'ACME Insurance');
    const elsewhere = await category(other, 'Food');
    await budget(other, 'Food', elsewhere, 'monthly', 50);
    await expense(other, elsewhere, 999, 'ACME Store - Cake');

    const result = await leftFor(owner);

    const year = new Date().getFullYear();
    const daysInYear = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000;
    const allowed = round2(800 + (3650 * daysInMonth()) / daysInYear);
    expect(result).toEqual({
      month: month(),
      periodEnd: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      currency: 'USD',
      budgeted: true,
      allowed,
      // Groceries 200 once (Groceries' own budget is part of Food's), insurance 100.
      spent: 300,
      left: round2(allowed - 300),
      unconverted: [],
    });
  });

  it('plans a category with a monthly and a weekly budget once, at the stricter', async () => {
    const owner = await account('stricter');
    const fuel = await category(owner, 'Fuel');
    await budget(owner, 'Fuel', fuel, 'monthly', 300);
    // 10 a day, more than the monthly's 300 spread over the month in a short month.
    await budget(owner, 'Fuel weekly', fuel, 'weekly', 70);
    await expense(owner, fuel, 40, 'ACME Fuel');

    const result = await leftFor(owner);

    expect(result).toMatchObject({ allowed: Math.min(300, 10 * daysInMonth()), spent: 40 });
  });

  it("gives a subcategory's budget the days its parent's does not govern", async () => {
    const owner = await account('days');
    const home = await category(owner, 'Home');
    const tools = await category(owner, 'Tools', home);
    await budget(owner, 'Home', home, 'monthly', 600, { startsOn: `${month()}-16` });
    await budget(owner, 'Tools', tools, 'monthly', 300);
    await expense(owner, tools, 25, 'ACME Store - Drill');

    const result = await leftFor(owner);

    const days = daysInMonth();
    // Home's whole limit from the 16th on, Tools' 1st to 15th; today's row counts once, under whichever governs today.
    expect(result).toMatchObject({
      allowed: round2(600 + (300 * 15) / days),
      spent: 25,
    });
  });

  it('gives what the budget cards add up to when monthly budgets start or end inside the month', async () => {
    const owner = await account('window');
    const food = await category(owner, 'Food');
    const trips = await category(owner, 'Trips');
    const tools = await category(owner, 'Tools');
    await budget(owner, 'Food', food, 'monthly', 800);
    // Starts today, whatever day of the month it is.
    await budget(owner, 'Trips', trips, 'monthly', 500.05, { startsOn: today() });
    await budget(owner, 'Tools', tools, 'monthly', 150.01, {
      startsOn: `${month()}-01`,
      endsOn: today(),
    });
    await expense(owner, food, 200, 'ACME Store - Bread');
    await expense(owner, trips, 40.5, 'ACME Rail');
    await expense(owner, tools, 25, 'ACME Store - Drill');

    const result = await leftFor(owner);
    const cards: Array<{ availableAmount: number; spentAmount: number }> = (
      await as(owner, request(server()).get('/budgets')).query({ date: today() }).expect(200)
    ).body;

    expect(result).toMatchObject({ allowed: 1450.06, spent: 265.5, left: 1184.56 });
    expect(round2(cards.reduce((sum, card) => sum + card.availableAmount - card.spentAmount, 0))).toBe(
      result.left,
    );
    // Budget vs Actual over the same month plans the same money.
    const report = (
      await as(owner, request(server()).post('/reports/preview'))
        .send({
          templateId: 'budget-vs-actual',
          dateFrom: `${month()}-01`,
          dateTo: `${month()}-${String(daysInMonth()).padStart(2, '0')}`,
          format: 'pdf',
        })
        .expect(201)
    ).body;
    expect(report.sections[0].total[4]).toBe(result.allowed);
  });

  it('gives a rollover budget that ended on the 1st what its card shows after a limit change today', async () => {
    const owner = await account('ended');
    const tools = await category(owner, 'Tools');
    const now = new Date();
    const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const previousMonth = `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, '0')}`;
    const created = await budget(owner, 'Tools', tools, 'monthly', 400, {
      rolloverMode: 'carry',
      startsOn: `${previousMonth}-01`,
      endsOn: `${month()}-01`,
    });
    // Last month's 400 is carried; this month's limit is 600 from today on.
    await as(owner, request(server()).put(`/budgets/${created.body.id}`)).send({ limitAmount: 600 }).expect(200);

    const result = await leftFor(owner);
    const [card] = (await as(owner, request(server()).get('/budgets')).query({ date: today() }).expect(200)).body;

    expect(card.availableAmount).toBe(1000);
    expect(result).toMatchObject({ allowed: 1000, left: 1000 });
  });

  it("answers in the workspace's currency when every budget is in another one", async () => {
    const owner = await account('foreign');
    await dataSource.query('UPDATE workspaces SET currency = $2 WHERE id = $1', [
      owner.workspaceId,
      'USD',
    ]);
    const travel = await category(owner, 'Travel');
    await budget(owner, 'Travel', travel, 'monthly', 100, { currency: 'EUR' });
    await expense(owner, travel, 40, 'ACME Rail', 'EUR');
    await as(owner, request(server()).post('/exchange-rates/manual'))
      .send({ from: 'EUR', to: 'USD', rate: 2, date: today() })
      .expect(201);

    // One currency with the dashboard's "Spent": never the budget's beside the workspace's.
    expect(await leftFor(owner)).toEqual({
      month: month(),
      periodEnd: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      currency: 'USD',
      budgeted: true,
      allowed: 200,
      spent: 80,
      left: 120,
      unconverted: [],
    });
  });

  it("leaves the figures unknown when the budget's currency has no rate to the workspace's", async () => {
    const owner = await account('norate');
    await dataSource.query('UPDATE workspaces SET currency = $2 WHERE id = $1', [
      owner.workspaceId,
      'USD',
    ]);
    const travel = await category(owner, 'Travel');
    await budget(owner, 'Travel', travel, 'monthly', 100, { currency: 'ZZE' });

    expect(await leftFor(owner)).toMatchObject({
      currency: 'USD',
      allowed: null,
      spent: null,
      left: null,
      unconverted: ['ZZE'],
      // Asked at the limit's period end; the tile's link brings a day ahead back to today.
      missing: [{ currency: 'ZZE', firstDay: `${month()}-${String(daysInMonth()).padStart(2, '0')}` }],
    });
  });
});
