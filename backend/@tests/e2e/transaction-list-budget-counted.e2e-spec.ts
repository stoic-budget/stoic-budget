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
 * The All transactions list says which rows a budget of their category counts
 * (`countsInBudget`), by the rule the budget's spent figure follows: a transfer
 * leg booked to a budgeted category is listed under it, but the budget has no part of it.
 */
describe('Transaction list: rows a budget counts (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const email = `budget-counted-${stamp}@example.com`;
  let owner: E2eAccount;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const today = () => new Date().toISOString().slice(0, 10);

  /** Books an expense in the category and answers its row id. */
  async function book(categoryId: string, amount: number, merchant: string): Promise<string> {
    const created = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'USD')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', today())
      .expect(201);
    const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [
      created.body.id,
    ]);
    return row.id;
  }

  const setRow = (id: string, assignments: string) =>
    dataSource.query(`UPDATE transactions SET ${assignments} WHERE id = $1`, [id]);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Member One');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('flags only the rows the budget spent figure counts', async () => {
    const category = await as(request(server()).post('/categories'))
      .send({ name: `Groceries ${stamp}`, type: 'expense' })
      .expect(201);
    const categoryId: string = category.body.id;
    const budget = await as(request(server()).post('/budgets'))
      .send({ name: 'Groceries monthly', categoryId, limitAmount: 300, periodType: 'monthly', currency: 'USD' })
      .expect(201);

    const expense = await book(categoryId, 70, 'ACME Store - Weekly shop');
    const transfer = await book(categoryId, 500, 'To savings');
    await setRow(transfer, "transfer_pair_id = gen_random_uuid(), transfer_pair_kind = 'transfer'");
    const adjustment = await book(categoryId, 40, 'Balance correction');
    await setRow(adjustment, "transfer_pair_id = gen_random_uuid(), transfer_pair_kind = 'adjustment'");
    const leftOut = await book(categoryId, 900, 'ACME Store - Fridge');
    await as(request(server()).put(`/transactions/${leftOut}`))
      .send({ excludedFromBudgets: true })
      .expect(200);
    const waiting = await book(categoryId, 25, 'ACME Store - Not confirmed');
    await setRow(waiting, 'is_verified = false');
    // A returned purchase: income booked to the spending category, taken off the spent figure.
    const refund = await book(categoryId, 10, 'ACME Store - Return');
    await as(request(server()).put(`/transactions/${refund}`))
      .send({ debit: 0, credit: 10, categoryId })
      .expect(200);

    const list = await as(request(server()).get('/transactions'))
      .query({ running_balance: '1', limit: 50 })
      .expect(200);
    const counted = new Map<string, boolean>(
      list.body.data.map((row: { id: string; countsInBudget: boolean }) => [row.id, row.countsInBudget]),
    );

    expect(Object.fromEntries([expense, transfer, adjustment, leftOut, waiting, refund].map(id => [id, counted.get(id)]))).toEqual({
      [expense]: true,
      [transfer]: false,
      [adjustment]: false,
      [leftOut]: false,
      [waiting]: false,
      [refund]: true,
    });
    // The same rows as the budget's own figure: 70 spent, less the 10 returned.
    const spent = await as(request(server()).get(`/budgets/${budget.body.id}`)).expect(200);
    expect(Number(spent.body.spentAmount)).toBe(60);
  });

  it('flags the rows without the running balance too', async () => {
    const list = await as(request(server()).get('/transactions')).query({ limit: 5 }).expect(200);

    expect(list.body.data.length).toBeGreaterThan(0);
    for (const row of list.body.data) expect(typeof row.countsInBudget).toBe('boolean');
  });
});
