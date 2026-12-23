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
