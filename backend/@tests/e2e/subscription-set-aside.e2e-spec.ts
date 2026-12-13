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
 * The monthly set-aside of a yearly charge is the figure its savings goal asks
 * for: on the subscription row, in the sinking-fund list and in the goal plan,
 * after money went into the goal, without a charge date, and under a month
 * that starts on another day than the 1st (#1367). Each test has a workspace
 * of its own.
 */
describe('Subscription set-aside (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails: string[] = [];

  const server = () => app.getHttpServer();
  const dayOf = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const monthsAhead = (months: number, day?: number) => {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() + months);
    date.setDate(day ?? Math.min(new Date().getDate(), 28));
    return dayOf(date);
  };

  async function workspace() {
    const email = `subs-set-aside-${stamp}-${emails.length}@example.com`;
    emails.push(email);
    const owner: E2eAccount = await registerAccount(app, email, 'Member One');
    const as = (req: request.Test) =>
      req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
    const yearly = async (amount: number, nextChargeDate: string | null) => {
      const created = await as(request(server()).post('/subscriptions'))
        .send({ vendorName: 'ACME Cloud', amount, frequency: 'annual', currency: 'USD', nextChargeDate })
        .expect(201);
      await as(request(server()).post(`/subscriptions/${created.body.id}/confirm`)).expect(201);
      return created.body.id as string;
    };
    /** The row's, the fund list's and the goal plan's monthly figures. */
    const figures = async (id: string, goalId: string) => {
      const listed = await as(request(server()).get('/subscriptions?status=active')).expect(200);
      const funds = await as(request(server()).get('/subscriptions/sinking-funds')).expect(200);
      const plan = await as(request(server()).get(`/goals/${goalId}/plan`)).expect(200);
      return {
        row: listed.body.find((item: { id: string }) => item.id === id).monthlySetAside,
        fund: funds.body.find((item: { subscriptionId: string }) => item.subscriptionId === id)
          .monthlySetAside,
        plan: plan.body.requiredPerMonth,
      };
    };
    const fundFor = async (id: string) =>
      (await as(request(server()).post(`/subscriptions/${id}/sinking-fund`)).expect(200)).body;
    return { owner, as, yearly, figures, fundFor };
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of emails) await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('counts what the goal already holds', async () => {
    const { as, yearly, figures, fundFor } = await workspace();
    const charge = 120;
    const id = await yearly(charge, monthsAhead(3));
    const { goalId } = await fundFor(id);
    const before = await figures(id, goalId);
    expect(before.row).toBe(before.plan);

    const contribution = 60;
    await as(request(server()).post(`/goals/${goalId}/contributions`))
      .send({ amount: contribution })
      .expect(201);
    const after = await figures(id, goalId);

    // Months left times the monthly figure: what is left, no longer the whole charge.
    expect(after.plan).toBeCloseTo(before.plan * ((charge - contribution) / charge), 2);
    expect(after.row).toBe(after.plan);
    expect(after.fund).toBe(after.plan);
  });

  it('names no monthly figure for a charge without a date', async () => {
    const { yearly, figures, fundFor } = await workspace();
    const id = await yearly(120, null);
    const created = await fundFor(id);

    expect(created.monthlySetAside).toBeNull();
    expect(await figures(id, created.goalId)).toEqual({ row: null, fund: null, plan: null });
  });

  it('counts months by the workspace month, not the calendar', async () => {
    const { owner, as, yearly, figures, fundFor } = await workspace();
    // A start day that puts today and the charge day on different sides of
    // it, so the pay-period count differs from the calendar count by one.
    const today = new Date().getDate();
    const [startDay, chargeDay] = today < 28 ? [today + 1, 28] : [2, 1];
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ monthStart: { kind: 'day', day: startDay } })
      .expect(200);
    const charge = 120;
    const id = await yearly(charge, monthsAhead(3, chargeDay));
    const { goalId } = await fundFor(id);

    const calendarCount = 4;
    const result = await figures(id, goalId);
    expect(result.row).toBe(result.plan);
    expect(result.fund).toBe(result.plan);
    expect(result.row).not.toBe(charge / calendarCount);
  });
});
