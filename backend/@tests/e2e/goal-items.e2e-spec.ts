vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { Schema } from 'effect';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { GoalItemsResponse } from '../../src/contracts';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * Goal cost lines are the first routes validated by a contract from
 * packages/contracts instead of a class-validator DTO: the body goes through
 * the Effect Schema pipe and every answer must decode as GoalItemsResponse.
 */
describe('Goal items (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `goal-items-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let goalId: string;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const decode = Schema.decodeUnknownSync(GoalItemsResponse, { onExcessProperty: 'error' });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    // As in main.ts: the global pipe must not get in the way of the schema.
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, email, 'Goal Items Owner');
    const goal = await as(request(server()).post('/goals'))
      .send({ name: 'Move to Lisbon', targetAmount: 1000, currency: 'EUR' })
      .expect(201);
    goalId = goal.body.id;
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('adds, edits and removes a line, answering with the whole list each time', async () => {
    const created = await as(request(server()).post(`/goals/${goalId}/items`))
      .send({ name: 'Visa', estimatedAmount: 120, dueMonth: '2026-11', note: null })
      .expect(201);
    const afterCreate = decode(created.body);
    expect(afterCreate.items).toEqual([
      expect.objectContaining({
        name: 'Visa',
        estimatedAmount: 120,
        actualAmount: null,
        currency: 'EUR',
        dueMonth: '2026-11',
        status: 'planned',
      }),
    ]);
    expect(afterCreate.summary).toMatchObject({ estimatedTotal: 120, unallocated: 880 });

    const itemId = afterCreate.items[0].id;
    const updated = await as(request(server()).patch(`/goals/${goalId}/items/${itemId}`))
      .send({ actualAmount: 150, status: 'paid' })
      .expect(200);
    expect(decode(updated.body).summary).toMatchObject({ committedTotal: 150, paidTotal: 150 });

    const listed = await as(request(server()).get(`/goals/${goalId}/items`)).expect(200);
    expect(decode(listed.body).items[0]).toMatchObject({ actualAmount: 150, status: 'paid' });

    const removed = await as(request(server()).delete(`/goals/${goalId}/items/${itemId}`)).expect(
      200,
    );
    expect(decode(removed.body).items).toEqual([]);
  });

  it('shows no total for a line in a currency with no rate, until a rate is added', async () => {
    const goal = await as(request(server()).post('/goals'))
      .send({ name: 'Buy a bike', targetAmount: 500, currency: 'EUR' })
      .expect(201);
    const created = await as(request(server()).post(`/goals/${goal.body.id}/items`))
      .send({ name: 'Frame', estimatedAmount: 40, currency: 'ZZQ' })
      .expect(201);
    const before = decode(created.body).summary;
    expect(before).toMatchObject({
      estimatedTotal: null,
      committedTotal: null,
      unallocated: null,
      missing: [{ currency: 'ZZQ' }],
    });

    const today = new Date().toISOString().slice(0, 10);
    await as(request(server()).post('/exchange-rates/manual'))
      .send({ from: 'ZZQ', to: 'EUR', rate: 0.5, date: today })
      .expect(201);
    const after = await as(request(server()).get(`/goals/${goal.body.id}/items`)).expect(200);
    expect(decode(after.body).summary).toMatchObject({
      estimatedTotal: 20,
      unallocated: 480,
      missing: [],
    });
  });

  it('tells no plan for a goal in a currency with no rate, until a rate is added', async () => {
    const workspaceCurrency = (await as(request(server()).get('/wallets/summary')).expect(200)).body
      .currency;
    const goal = await as(request(server()).post('/goals'))
      .send({ name: 'Island trip', targetAmount: 900, currency: 'ZZR' })
      .expect(201);
    const before = (await as(request(server()).get(`/goals/${goal.body.id}/plan`)).expect(200))
      .body;
    expect(before).toMatchObject({
      status: 'unknown',
      saved: null,
      remaining: null,
      capacity: { income: null, committed: null, free: null },
      missing: [{ currency: 'ZZR' }],
    });
    expect(before.target.declared).toBeNull();

    const today = new Date().toISOString().slice(0, 10);
    await as(request(server()).post('/exchange-rates/manual'))
      .send({ from: 'ZZR', to: workspaceCurrency, rate: 2, date: today })
      .expect(201);
    const after = (await as(request(server()).get(`/goals/${goal.body.id}/plan`)).expect(200)).body;
    expect(after.missing).toEqual([]);
    expect(after.status).not.toBe('unknown');
    expect(after.target.declared).toBe(1800);
  });

  it('rejects what the contract does not allow, in the usual 400 shape', async () => {
    const res = await as(request(server()).post(`/goals/${goalId}/items`))
      .send({ name: '', estimatedAmount: -5, dueMonth: '2026-13', status: null, extra: 1 })
      .expect(400);

    expect(res.body.error.code).toBe('REQUEST_INVALID');
    expect(res.body.error.details.issues).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^name: /),
        expect.stringMatching(/^estimatedAmount: /),
        'dueMonth: dueMonth must be in YYYY-MM format',
        expect.stringMatching(/^status: /),
        expect.stringMatching(/^extra: /),
      ]),
    );
  });
});
