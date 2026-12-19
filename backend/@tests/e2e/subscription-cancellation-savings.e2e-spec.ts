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
 * "Record cancellation" sends no figure: the cancelled subscription saves a
 * year of its price, the summary's "Realized annual savings" counts it
 * although the row is no longer active, and bringing it back undoes it (#1366).
 * Each test has a workspace of its own.
 */
describe('Subscription cancellation savings (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails: string[] = [];

  const server = () => app.getHttpServer();
  const inDays = (days: number) =>
    new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

  /** A fresh workspace in EUR, and a request helper signed in to it. */
  async function workspace() {
    const email = `subs-cancel-savings-${stamp}-${emails.length}@example.com`;
    emails.push(email);
    const owner: E2eAccount = await registerAccount(app, email, 'Member One');
    const as = (req: request.Test) =>
      req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ currency: 'EUR' })
      .expect(200);
    const subscribe = async (vendorName: string, amount: number, currency = 'EUR') => {
      const created = await as(request(server()).post('/subscriptions'))
        .send({ vendorName, amount, frequency: 'monthly', currency, nextChargeDate: inDays(10) })
        .expect(201);
      await as(request(server()).post(`/subscriptions/${created.body.id}/confirm`)).expect(201);
      return created.body.id as string;
    };
    const summary = async () =>
      (await as(request(server()).get('/subscriptions/summary')).expect(200)).body;
    return { as, subscribe, summary };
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

  it('counts a year of the price as saved, and takes it back when the subscription returns', async () => {
    const { as, subscribe, summary } = await workspace();
    const monthlyPrice = 15;
    const id = await subscribe('ACME Streaming', monthlyPrice);
    expect((await summary()).realizedAnnualSavings).toBe(0);

    // What the drawer's button sends: the decision alone.
    await as(request(server()).post(`/subscriptions/${id}/decisions`))
      .send({ decision: 'cancelled' })
      .expect(201);
    expect((await summary()).realizedAnnualSavings).toBe(monthlyPrice * 12);

    await as(request(server()).put(`/subscriptions/${id}`)).send({ status: 'active' }).expect(200);
    expect((await summary()).realizedAnnualSavings).toBe(0);
  });

  it('keeps a figure the person names', async () => {
    const { as, subscribe, summary } = await workspace();
    const id = await subscribe('ACME Gym', 40);

    await as(request(server()).post(`/subscriptions/${id}/decisions`))
      .send({ decision: 'cancelled', realizedAnnualSavings: 100 })
      .expect(201);

    expect((await summary()).realizedAnnualSavings).toBe(100);
  });

  it('saves a year of the price when the status is set to cancelled directly', async () => {
    const { as, subscribe, summary } = await workspace();
    const id = await subscribe('ACME News', 8);

    await as(request(server()).put(`/subscriptions/${id}`))
      .send({ status: 'cancelled' })
      .expect(200);

    expect((await summary()).realizedAnnualSavings).toBe(8 * 12);
  });

  it('blanks only the savings when a cancelled one has no rate, not what is still paid', async () => {
    const { as, subscribe, summary } = await workspace();
    await subscribe('ACME Music', 10);
    // XTS is the code ISO keeps for testing: no source has a rate for it.
    const foreign = await subscribe('ACME Test Plan', 20, 'XTS');
    await as(request(server()).post(`/subscriptions/${foreign}/decisions`))
      .send({ decision: 'cancelled' })
      .expect(201);

    const after = await summary();

    expect(after.totalMonthlyCost).toBe(10);
    expect(after.upcoming30DaysAmount).toBe(10);
    expect(after.priceChangeYearlyEffect).toBe(0);
    expect(after.realizedAnnualSavings).toBeNull();
    expect(after.missingRates).toEqual(['XTS']);
  });
});
