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

/** Manual entry with "Money in": a refund under a spending category, income under an income one. */
describe('Manual money in (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const email = `manual-money-in-${stamp}@example.com`;
  let owner: E2eAccount;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const today = () => new Date().toISOString().slice(0, 10);

  const category = async (name: string, type: 'expense' | 'income'): Promise<string> =>
    (
      await as(request(server()).post('/categories'))
        .send({ name: `${name} ${stamp}`, type })
        .expect(201)
    ).body.id;

  const enter = (categoryId: string, amount: number, direction?: 'in' | 'out') => {
    const req = as(request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'USD')
      .field('merchant', 'ACME Store - Return')
      .field('categoryId', categoryId)
      .field('date', today());
    return direction ? req.field('direction', direction) : req;
  };

  const rowOf = async (statementId: string) =>
    (
      await dataSource.query(
        'SELECT transaction_type, debit, credit, category_id FROM transactions WHERE statement_id = $1',
        [statementId],
      )
    )[0];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Manual Money In Owner');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('books money in under a spending category as a refund that lowers the budget', async () => {
    const clothes = await category('Clothes', 'expense');
    const budget = await as(request(server()).post('/budgets'))
      .send({ name: 'Clothes', categoryId: clothes, limitAmount: 200, periodType: 'monthly', currency: 'USD' })
      .expect(201);
    await enter(clothes, 100).expect(201);
    const refund = await enter(clothes, 45, 'in').expect(201);

    const row = await rowOf(refund.body.id);
    expect(row.transaction_type).toBe('income');
    expect(Number(row.credit)).toBe(45);
    expect(row.debit).toBeNull();

    const spent = await as(request(server()).get(`/budgets/${budget.body.id}`)).expect(200);
    expect(Number(spent.body.spentAmount)).toBe(55);
  });

  it('books money in under an income category as income', async () => {
    const gifts = await category('Gifts', 'income');
    const created = await enter(gifts, 30, 'in').expect(201);
    const row = await rowOf(created.body.id);
    expect(row.transaction_type).toBe('income');
    expect(Number(row.credit)).toBe(30);
  });

  it('treats the same refund entered twice as a duplicate, and not as the expense', async () => {
    const shop = await category('Shop', 'expense');
    await enter(shop, 77, 'in').expect(201);
    await enter(shop, 77, 'in').expect(409);
    await enter(shop, 77).expect(201);
    await enter(shop, 77).expect(409);
  });

  it('does not read a money-in entry again, which would turn it into an expense', async () => {
    const shop = await category('Reread', 'expense');
    const refund = await enter(shop, 15, 'in').expect(201);
    await as(request(server()).post(`/statements/${refund.body.id}/reprocess`)).expect(400);
    const expense = await enter(shop, 16).expect(201);
    await as(request(server()).post(`/statements/${expense.body.id}/reprocess`)).expect(201);
  });

  it('still refuses an income category for money out, and keeps money out as it was', async () => {
    const gifts = await category('Gifts out', 'income');
    await enter(gifts, 30).expect(400);
    await enter(gifts, 30, 'out').expect(400);
    const food = await category('Food', 'expense');
    const spent = await enter(food, 12, 'out').expect(201);
    const row = await rowOf(spent.body.id);
    expect(row.transaction_type).toBe('expense');
    expect(Number(row.debit)).toBe(12);
    expect(row.credit).toBeNull();
  });
});
