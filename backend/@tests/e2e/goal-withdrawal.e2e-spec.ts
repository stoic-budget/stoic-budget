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
 * #1365: a goal could be withdrawn below zero. A withdrawal larger than what
 * was saved is refused, also when several arrive at once (each saw the same
 * total before any was written). #1360: a repeated key answers the first one.
 */
describe('Goal withdrawals (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `goal-withdrawal-${Date.now()}@example.com`;
  let owner: E2eAccount;
  const server = () => app.getHttpServer();
  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const add = (goalId: string, amount: number, key?: string) => {
    const req = as(request(server()).post(`/goals/${goalId}/contributions`));
    return (key ? req.set('idempotency-key', key) : req).send({ amount });
  };
  const savedOn = async (goalId: string) =>
    (await as(request(server()).get(`/goals/${goalId}`)).expect(200)).body.currentAmount as number;
  const newGoal = async () =>
    (
      await as(request(server()).post('/goals'))
        .send({ name: 'Kayak', targetAmount: 1000, currency: 'USD' })
        .expect(201)
    ).body.id as string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Member One');
  });

  afterAll(async () => {
    await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('refuses a withdrawal larger than what was saved, and allows taking all of it', async () => {
    const goalId = await newGoal();
    await add(goalId, 350).expect(201);

    const refused = await add(goalId, -1000).expect(409);
    expect(refused.body.error.code).toBe('GOAL_WITHDRAWAL_OVER_SAVED');
    await add(goalId, -350).expect(201);
    expect(await savedOn(goalId)).toBe(0);
  });

  it('keeps a deposit that a withdrawal took money out of (#1811)', async () => {
    const goalId = await newGoal();
    const deposited = await add(goalId, 300).expect(201);
    const deposit = deposited.body.contributions.find(
      (row: { amount: number }) => row.amount === 300,
    );
    const withdrawn = await add(goalId, -200).expect(201);
    const withdrawal = withdrawn.body.contributions.find(
      (row: { amount: number }) => row.amount === -200,
    );
    const remove = (id: string) =>
      as(request(server()).delete(`/goals/${goalId}/contributions/${id}`));

    const refused = await remove(deposit.id).expect(409);
    expect(refused.body.error.code).toBe('GOAL_DEPOSIT_ALREADY_WITHDRAWN');
    expect(await savedOn(goalId)).toBe(100);

    // Without the withdrawal the deposit goes: the goal is back at zero, never below.
    await remove(withdrawal.id).expect(200);
    await remove(deposit.id).expect(200);
    expect(await savedOn(goalId)).toBe(0);
  });

  it('keeps a linked deposit that a withdrawal took money out of, on unlink or a move (#1811)', async () => {
    const goalId = await newGoal();
    const otherGoalId = await newGoal();
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    const category = (categories.body as Array<{ id: string; parentId: string | null }>).find(
      item => !item.parentId,
    );
    const created = await as(request(server()).post('/statements/manual-expense'))
      .field('categoryId', category?.id ?? '')
      .field('amount', '250')
      .field('currency', 'USD')
      .field('merchant', 'ACME Store - Refund')
      .field('date', new Date().toISOString().slice(0, 10))
      .expect(201);
    const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [
      created.body.id,
    ]);
    // An income row: linked to the goal, it is a deposit.
    await dataSource.query(`UPDATE transactions SET transaction_type = 'income' WHERE id = $1`, [
      row.id,
    ]);
    const link = (target: string | null) =>
      as(request(server()).put(`/transactions/${row.id}/goal`)).send({ goalId: target });
    await link(goalId).expect(200);
    await add(goalId, -200).expect(201);
    expect(await savedOn(goalId)).toBe(50);

    const unlinked = await link(null).expect(409);
    expect(unlinked.body.error.code).toBe('GOAL_DEPOSIT_ALREADY_WITHDRAWN');
    await link(otherGoalId).expect(409);
    expect(await savedOn(goalId)).toBe(50);
    expect(await savedOn(otherGoalId)).toBe(0);
  });

  it('links an expense up to what was saved, or one paying a planned cost line (#1937)', async () => {
    const goalId = await newGoal();
    await add(goalId, 300).expect(201);
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    const category = (categories.body as Array<{ id: string; parentId: string | null }>).find(
      item => !item.parentId,
    );
    const created = await as(request(server()).post('/statements/manual-expense'))
      .field('categoryId', category?.id ?? '')
      .field('amount', '800')
      .field('currency', 'USD')
      .field('merchant', 'ACME Store - Paddle')
      .field('date', new Date().toISOString().slice(0, 10))
      .expect(201);
    const [row] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [
      created.body.id,
    ]);
    const link = (goalItemId?: string) =>
      as(request(server()).put(`/transactions/${row.id}/goal`)).send({ goalId, goalItemId });

    const refused = await link().expect(409);
    expect(refused.body.error.code).toBe('GOAL_WITHDRAWAL_OVER_SAVED');
    expect(await savedOn(goalId)).toBe(300);

    const lines = await as(request(server()).post(`/goals/${goalId}/items`))
      .send({ name: 'Paddle', estimatedAmount: 500 })
      .expect(201);
    await link(lines.body.items[0].id).expect(200);
    expect(await savedOn(goalId)).toBe(-500);
    // The same link again (a saved edit in the drawer) is not a second expense.
    await link().expect(200);
    // Giving up the line would leave an ordinary expense larger than what was saved.
    const cleared = await as(request(server()).put(`/transactions/${row.id}/goal`))
      .send({ goalId, goalItemId: null })
      .expect(409);
    expect(cleared.body.error.code).toBe('GOAL_WITHDRAWAL_OVER_SAVED');
  });

  it('removes a deposit once when two removes of it arrive at once', async () => {
    const goalId = await newGoal();
    const deposited = await add(goalId, 300).expect(201);
    const [deposit] = deposited.body.contributions;
    const remove = () =>
      as(request(server()).delete(`/goals/${goalId}/contributions/${deposit.id}`));

    const answers = await Promise.all([remove(), remove()]);

    // The second finds it gone: not a refusal about withdrawals that do not exist.
    expect(answers.map(answer => answer.status).every(status => [200, 404].includes(status))).toBe(
      true,
    );
    expect(await savedOn(goalId)).toBe(0);
    const removals = await dataSource.query(
      `SELECT id FROM audit_events WHERE entity_id = $1 AND meta ->> 'change' = 'contribution_removed'`,
      [goalId],
    );
    expect(removals).toHaveLength(1);
  });

  it('never goes below zero when withdrawals arrive at once', async () => {
    const goalId = await newGoal();
    await add(goalId, 350).expect(201);

    const answers = await Promise.all(Array.from({ length: 10 }, () => add(goalId, -100)));

    expect(answers.filter(answer => answer.status === 201)).toHaveLength(3);
    expect(answers.every(answer => [201, 409].includes(answer.status))).toBe(true);
    expect(await savedOn(goalId)).toBe(50);
  });

  it('books a repeated Save of one form once', async () => {
    const goalId = await newGoal();

    await add(goalId, 100, 'form-1:100').expect(201);
    await add(goalId, 100, 'form-1:100').expect(201);

    expect(await savedOn(goalId)).toBe(100);
  });
});
