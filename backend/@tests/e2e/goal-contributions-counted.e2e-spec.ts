import { EventEmitter2 } from '@nestjs/event-emitter';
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

/** A goal counts a contribution made of a row only while the row itself counts. */
describe('Goal contributions follow their rows (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `goal-counted-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  /** A goal holding `saved`, enough for the expense the test links to it (#1937). */
  const fundedGoal = async (name: string, targetAmount: number, saved: number) => {
    const goal = await as(request(server()).post('/goals'))
      .send({ name, targetAmount, currency: 'USD' })
      .expect(201);
    await as(request(server()).post(`/goals/${goal.body.id}/contributions`))
      .send({ amount: saved })
      .expect(201);
    return goal;
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Goal Owner');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('stops counting a contribution once its statement goes to the trash, and counts it again on restore', async () => {
    const goal = await fundedGoal('New bike', 1000, 300);
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    const category = (categories.body as Array<{ id: string; parentId: string | null }>).find(item => !item.parentId);
    const created = await as(request(server()).post('/statements/manual-expense'))
      .field('categoryId', category?.id ?? '')
      .field('amount', '250')
      .field('currency', 'USD')
      .field('merchant', 'ACME Store - Bike fund')
      .field('date', new Date().toISOString().slice(0, 10))
      .expect(201);
    const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [created.body.id]);
    await as(request(server()).put(`/transactions/${row.id}/goal`)).send({ goalId: goal.body.id }).expect(200);
    const saved = async () => (await as(request(server()).get(`/goals/${goal.body.id}`)).expect(200)).body.currentAmount;
    // A purchase linked to the goal is money taken from it.
    expect(await saved()).toBe(50);

    await as(request(server()).post(`/statements/${created.body.id}/trash`)).expect(200);
    expect(await saved()).toBe(300);
    // The goal page lists what it counts: the trashed row's movement is gone too.
    const detail = await as(request(server()).get(`/goals/${goal.body.id}`)).expect(200);
    expect(detail.body.contributions).toEqual([expect.objectContaining({ amount: 300 })]);

    await as(request(server()).post(`/statements/${created.body.id}/restore`)).expect(201);
    expect(await saved()).toBe(50);
  });

  it('moves the goal at once for a row still waiting in Review', async () => {
    const goal = await fundedGoal('Camera', 500, 100);
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    const category = (categories.body as Array<{ id: string; parentId: string | null }>).find(item => !item.parentId);
    const created = await as(request(server()).post('/statements/manual-expense'))
      .field('categoryId', category?.id ?? '')
      .field('amount', '80')
      .field('currency', 'USD')
      .field('merchant', 'ACME Store - Lens')
      .field('date', new Date().toISOString().slice(0, 10))
      .expect(201);
    const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [created.body.id]);
    await dataSource.query('UPDATE transactions SET is_verified = false WHERE id = $1', [row.id]);

    await as(request(server()).put(`/transactions/${row.id}/goal`)).send({ goalId: goal.body.id }).expect(200);

    const detail = await as(request(server()).get(`/goals/${goal.body.id}`)).expect(200);
    expect(detail.body.currentAmount).toBe(20);
  });

  it("follows a linked row's amount when it is edited outside the drawer (#609)", async () => {
    const goal = await fundedGoal('Kayak', 900, 200);
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    const category = (categories.body as Array<{ id: string; parentId: string | null }>).find(item => !item.parentId);
    const created = await as(request(server()).post('/statements/manual-expense'))
      .field('categoryId', category?.id ?? '')
      .field('amount', '120')
      .field('currency', 'USD')
      .field('merchant', 'ACME Store - Paddle')
      .field('date', new Date().toISOString().slice(0, 10))
      .expect(201);
    const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [created.body.id]);
    await as(request(server()).put(`/transactions/${row.id}/goal`)).send({ goalId: goal.body.id }).expect(200);
    const saved = async () => (await as(request(server()).get(`/goals/${goal.body.id}`)).expect(200)).body.currentAmount;
    expect(await saved()).toBe(80);

    // The statement page and a bulk edit both go through the bulk update.
    await as(request(server()).post('/transactions/bulk-update'))
      .send({ items: [{ id: row.id, updates: { debit: 95 } }] })
      .expect(200);

    // Refreshed once the edit commits.
    let amount = await saved();
    for (let tries = 0; amount !== 105 && tries < 20; tries++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      amount = await saved();
    }
    expect(amount).toBe(105);
    // Still money taken from the goal, as the purchase was.
    const [stored] = await dataSource.query(
      'SELECT amount::float AS amount FROM goal_contributions WHERE transaction_id = $1',
      [row.id],
    );
    expect(stored.amount).toBe(-95);

    // update() reaches no subscriber: a receipt's edit synced to its row says so by event.
    // It grew past what was saved: the goal follows the real amount, below zero (#1937).
    await dataSource.query('UPDATE transactions SET debit = 240, amount = 240 WHERE id = $1', [row.id]);
    app.get(EventEmitter2).emit('transactions.money-changed', { workspaceId: owner.workspaceId, transactionIds: [row.id] });
    let followed = await saved();
    for (let tries = 0; followed !== -40 && tries < 20; tries++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      followed = await saved();
    }
    expect(followed).toBe(-40);
  });
});
