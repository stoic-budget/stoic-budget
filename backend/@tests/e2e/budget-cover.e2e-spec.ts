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

/** An overspent budget is covered from one with room, for the month we are in only. */
describe('Budget cover (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const email = `budget-cover-${stamp}@example.com`;
  let owner: E2eAccount;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const pad = (value: number) => String(value).padStart(2, '0');
  const today = () => {
    const day = new Date();
    return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
  };

  /** A monthly budget with `spent` already booked this month. */
  async function budget(name: string, limit: number, spent: number, currency = 'USD') {
    const category = await as(request(server()).post('/categories'))
      .send({ name: `${name} ${stamp}`, type: 'expense' })
      .expect(201);
    if (spent > 0) {
      await as(request(server()).post('/statements/manual-expense'))
        .field('amount', String(spent))
        .field('currency', currency)
        .field('merchant', `ACME ${name}`)
        .field('categoryId', category.body.id)
        .field('date', today())
        .expect(201);
    }
    const created = await as(request(server()).post('/budgets'))
      .send({
        name,
        categoryId: category.body.id,
        limitAmount: limit,
        periodType: 'monthly',
        currency,
        rolloverMode: 'carry',
      })
      .expect(201);
    return created.body.id as string;
  }
  const get = async (id: string, date?: string) =>
    (await as(request(server()).get(`/budgets/${id}${date ? '' : ''}`)).expect(200)).body;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Budget Cover Owner');
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('raises one budget and lowers the other by the amount, then undoes it', async () => {
    const dining = await budget('Dining out', 300, 360);
    const clothing = await budget('Clothing', 200, 120);

    const covered = await as(request(server()).post(`/budgets/${dining}/cover`))
      .send({ fromBudgetId: clothing, amount: 60 })
      .expect(201);

    expect(covered.body).toMatchObject({ limitAmount: '300.00', availableAmount: 360, carriedAmount: 0 });
    expect(covered.body.periodMoves).toEqual([
      expect.objectContaining({ amount: 60, peerId: clothing }),
    ]);
    expect(await get(clothing)).toMatchObject({ availableAmount: 140 });

    await as(request(server()).delete(`/budgets/${dining}/cover/${covered.body.periodMoves[0].id}`)).expect(200);
    expect(await get(dining)).toMatchObject({ availableAmount: 300, periodMoves: [] });
    expect(await get(clothing)).toMatchObject({ availableAmount: 200, periodMoves: [] });
  });

  it('refuses more than the other budget has left', async () => {
    const dining = await budget('Dining two', 300, 360);
    const clothing = await budget('Clothing two', 200, 120);

    await as(request(server()).post(`/budgets/${dining}/cover`))
      .send({ fromBudgetId: clothing, amount: 81 })
      .expect(400);

    expect(await get(clothing)).toMatchObject({ availableAmount: 200, periodMoves: [] });
  });

  it('refuses budgets of another currency or itself', async () => {
    const dining = await budget('Dining three', 300, 360);
    const euro = await budget('Clothing three', 200, 0, 'EUR');

    await as(request(server()).post(`/budgets/${dining}/cover`))
      .send({ fromBudgetId: euro, amount: 10 })
      .expect(400);
    await as(request(server()).post(`/budgets/${dining}/cover`))
      .send({ fromBudgetId: dining, amount: 10 })
      .expect(400);
  });

  it('leaves next month at the normal limits', async () => {
    const dining = await budget('Dining four', 300, 360);
    const clothing = await budget('Clothing four', 200, 0);
    await as(request(server()).post(`/budgets/${dining}/cover`))
      .send({ fromBudgetId: clothing, amount: 60 })
      .expect(201);

    const next = new Date();
    next.setDate(1);
    next.setMonth(next.getMonth() + 1);
    const day = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-15`;
    const list = await as(request(server()).get(`/budgets?date=${day}`)).expect(200);

    const rows = list.body as Array<{ id: string; availableAmount: number; carriedAmount: number }>;
    // Carry-over counts the covered month at 360, so its overspend is gone, not doubled.
    expect(rows.find(row => row.id === dining)).toMatchObject({ availableAmount: 300, carriedAmount: 0 });
    expect(rows.find(row => row.id === clothing)).toMatchObject({ availableAmount: 200 + 140 });
  });

  it("does not touch another workspace's budgets", async () => {
    const dining = await budget('Dining five', 300, 360);
    const otherEmail = `budget-cover-other-${stamp}@example.com`;
    const other = await registerAccount(app, otherEmail, 'Other Owner');
    try {
      const category = await request(server())
        .post('/categories')
        .set('Authorization', `Bearer ${other.token}`)
        .set('x-workspace-id', other.workspaceId)
        .send({ name: `Foreign ${stamp}`, type: 'expense' })
        .expect(201);
      const foreign = await request(server())
        .post('/budgets')
        .set('Authorization', `Bearer ${other.token}`)
        .set('x-workspace-id', other.workspaceId)
        .send({ name: 'Foreign', categoryId: category.body.id, limitAmount: 500, periodType: 'monthly', currency: 'USD' })
        .expect(201);

      await as(request(server()).post(`/budgets/${dining}/cover`))
        .send({ fromBudgetId: foreign.body.id, amount: 10 })
        .expect(404);
    } finally {
      await deleteUserByEmail(dataSource, otherEmail);
    }
  });

  it('takes the other half back when a budget is deleted or changes currency', async () => {
    const dining = await budget('Dining six', 300, 360);
    const clothing = await budget('Clothing six', 200, 0);
    await as(request(server()).post(`/budgets/${dining}/cover`))
      .send({ fromBudgetId: clothing, amount: 60 })
      .expect(201);

    await as(request(server()).delete(`/budgets/${clothing}`)).expect(200);
    expect(await get(dining)).toMatchObject({ availableAmount: 300, periodMoves: [] });

    const rent = await budget('Rent seven', 300, 360);
    const food = await budget('Food seven', 200, 0);
    await as(request(server()).post(`/budgets/${rent}/cover`))
      .send({ fromBudgetId: food, amount: 60 })
      .expect(201);
    await as(request(server()).put(`/budgets/${food}`)).send({ currency: 'EUR' }).expect(200);
    expect(await get(rent)).toMatchObject({ availableAmount: 300, periodMoves: [] });

    // Saving the same currency again leaves a move alone.
    const gas = await budget('Gas eight', 300, 360);
    const tea = await budget('Tea eight', 200, 0);
    await as(request(server()).post(`/budgets/${gas}/cover`))
      .send({ fromBudgetId: tea, amount: 60 })
      .expect(201);
    await as(request(server()).put(`/budgets/${tea}`)).send({ currency: 'USD', name: 'Tea' }).expect(200);
    expect(await get(gas)).toMatchObject({ availableAmount: 360 });
  });

  it('lets only one of two covers of the same room through', async () => {
    const left = await budget('Left nine', 300, 360);
    const right = await budget('Right nine', 300, 360);
    const source = await budget('Source nine', 200, 100);

    const answers = await Promise.all(
      [left, right].map(id =>
        as(request(server()).post(`/budgets/${id}/cover`)).send({ fromBudgetId: source, amount: 60 }),
      ),
    );

    expect(answers.map(answer => answer.status).sort()).toEqual([201, 400]);
    expect(await get(source)).toMatchObject({ availableAmount: 140 });
  });

  it('covers the exact overspend and takes all the room in a three-decimal currency (#2126)', async () => {
    // 14.193 spent of 10: 4.193 over. 4.204 spent of 10: 5.796 left.
    const overspend = 4.193;
    const room = 5.796;
    const dining = await budget('Dining fils', 10, 10 + overspend, 'KWD');
    const clothing = await budget('Clothing fils', 10, 10 - room, 'KWD');
    const gifts = await budget('Gifts fils', 10, 10 + room, 'KWD');
    const before = await get(dining);
    expect(before.spentAmount - before.availableAmount).toBeCloseTo(overspend, 6);

    await as(request(server()).post(`/budgets/${dining}/cover`))
      .send({ fromBudgetId: clothing, amount: overspend })
      .expect(201);
    const covered = await get(dining);
    expect(covered.availableAmount).toBe(covered.spentAmount);

    const donor = await get(clothing);
    expect(donor.availableAmount - donor.spentAmount).toBeCloseTo(room - overspend, 6);
    await as(request(server()).post(`/budgets/${gifts}/cover`))
      .send({ fromBudgetId: clothing, amount: room - overspend })
      .expect(201);
    const emptied = await get(clothing);
    expect(emptied.availableAmount).toBe(emptied.spentAmount);
  });

  it('stores an amount to the cent', async () => {
    const dining = await budget('Dining ten', 300, 360);
    const clothing = await budget('Clothing ten', 200, 0);
    await as(request(server()).post(`/budgets/${dining}/cover`))
      .send({ fromBudgetId: clothing, amount: 0.001 })
      .expect(400);
    const covered = await as(request(server()).post(`/budgets/${dining}/cover`))
      .send({ fromBudgetId: clothing, amount: 10.005 })
      .expect(201);
    expect(Number.isInteger(Math.round(covered.body.periodMoves[0].amount * 100))).toBe(true);
    expect(covered.body.periodMoves[0].amount * 100 - Math.round(covered.body.periodMoves[0].amount * 100)).toBeCloseTo(0);
  });
});
