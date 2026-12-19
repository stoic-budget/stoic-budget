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
 * A €9 monthly subscription due later this month, paid by hand today through
 * the drawer's "Add payment": the month shows it paid, so it is no longer due
 * in the next 30 days nor in the forecast, and the next charge is the one
 * after it (#1361).
 */
describe('Subscription paid before its date (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `subs-paid-early-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const dayOf = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, email, 'Member One');
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('counts the charge as paid everywhere, and keeps the one after it', async () => {
    const today = new Date();
    // The workspace month starts today, so a charge 12 days out is this month's.
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ currency: 'EUR', monthStart: { kind: 'day', day: Math.min(today.getDate(), 28) } })
      .expect(200);
    const due = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 12);
    const created = await as(request(server()).post('/subscriptions'))
      .send({
        vendorName: 'ACME Podcast Host',
        amount: 9,
        frequency: 'monthly',
        currency: 'EUR',
        nextChargeDate: dayOf(due),
      })
      .expect(201);
    const id = created.body.id;
    await as(request(server()).post(`/subscriptions/${id}/confirm`)).expect(201);
    const forecastHas = async () =>
      (await as(request(server()).get('/forecast?days=30')).expect(200)).body.events.some(
        (event: { kind: string; label: string }) =>
          event.kind === 'subscription' && event.label === 'ACME Podcast Host',
      );
    const before = (await as(request(server()).get('/subscriptions/summary')).expect(200)).body;
    expect(before.upcoming30DaysCount).toBe(1);
    expect(await forecastHas()).toBe(true);

    await as(request(server()).post(`/subscriptions/${id}/charges`))
      .send({ chargeDate: dayOf(today) })
      .expect(201);

    const status = (await as(request(server()).get('/subscriptions/month-status')).expect(200))
      .body;
    expect(status.items.find((item: { subscriptionId: string }) => item.subscriptionId === id))
      .toMatchObject({ paid: true });
    expect(status.unpaidCount).toBe(0);
    const after = (await as(request(server()).get('/subscriptions/summary')).expect(200)).body;
    expect(after.upcoming30DaysCount).toBe(0);
    expect(after.upcoming30DaysAmount).toBe(0);
    expect(await forecastHas()).toBe(false);
    const detail = (await as(request(server()).get(`/subscriptions/${id}`)).expect(200)).body;
    // A month on, on the same day or the month's last when it is shorter.
    const lastDay = new Date(due.getFullYear(), due.getMonth() + 2, 0).getDate();
    const following = new Date(due.getFullYear(), due.getMonth() + 1, Math.min(due.getDate(), lastDay));
    expect(detail.subscription.nextChargeDate).toBe(dayOf(following));
    expect(detail.subscription.lastChargeDate).toBe(dayOf(today));
  });

  const subscribe = async (vendorName: string, frequency: string, next: Date) => {
    const created = await as(request(server()).post('/subscriptions'))
      .send({ vendorName, amount: 9, frequency, currency: 'EUR', nextChargeDate: dayOf(next) })
      .expect(201);
    await as(request(server()).post(`/subscriptions/${created.body.id}/confirm`)).expect(201);
    return created.body.id as string;
  };
  const nextOf = async (id: string) =>
    (await as(request(server()).get(`/subscriptions/${id}`)).expect(200)).body.subscription
      .nextChargeDate;
  const forecastEvents = async (vendor: string) =>
    (await as(request(server()).get('/forecast?days=30')).expect(200)).body.events.filter(
      (event: { kind: string; label: string }) => event.kind === 'subscription' && event.label === vendor,
    ).length;
  const monthItem = async (id: string) =>
    (await as(request(server()).get('/subscriptions/month-status')).expect(200)).body.items.find(
      (item: { subscriptionId: string }) => item.subscriptionId === id,
    );

  it('owes the charge again once the early payment is deleted, everywhere at once', async () => {
    const today = new Date();
    const due = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 12);
    const id = await subscribe('ACME Radio', 'monthly', due);
    const payment = await as(request(server()).post(`/subscriptions/${id}/charges`))
      .send({ chargeDate: dayOf(today) })
      .expect(201);
    expect(await nextOf(id)).not.toBe(dayOf(due));

    await as(request(server()).delete(`/subscriptions/${id}/charges/${payment.body.id}`)).expect(
      response => {
        if (response.status >= 300) throw new Error(`delete answered ${response.status}`);
      },
    );

    expect(await nextOf(id)).toBe(dayOf(due));
    expect(await forecastEvents('ACME Radio')).toBe(1);
    expect(await monthItem(id)).toMatchObject({ paid: false });
  });

  it('keeps the charge paid while a second early payment of it is left', async () => {
    const today = new Date();
    const due = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 12);
    const id = await subscribe('ACME Weather', 'monthly', due);
    const pay = () =>
      as(request(server()).post(`/subscriptions/${id}/charges`)).send({ chargeDate: dayOf(today) }).expect(201);
    const first = await pay();
    const second = await pay();
    expect(second.body.expectedDate).toBe(dayOf(due));
    const paidAhead = await nextOf(id);

    await as(request(server()).delete(`/subscriptions/${id}/charges/${first.body.id}`)).expect(
      response => {
        if (response.status >= 300) throw new Error(`delete answered ${response.status}`);
      },
    );

    expect(await nextOf(id)).toBe(paidAhead);
    expect(await forecastEvents('ACME Weather')).toBe(0);
    expect(await monthItem(id)).toMatchObject({ paid: true });
  });

  it('a weekly charge paid 4 days late, after the sweep moved it on, leaves the next one owed', async () => {
    const today = new Date();
    // Added months ago; the sweep moved the charge of 4 days ago to 3 days from now.
    const rolled = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 3);
    const id = await subscribe('ACME Pool', 'weekly', rolled);
    await dataSource.query(
      "UPDATE subscriptions SET created_at = now() - interval '90 days' WHERE id = $1",
      [id],
    );
    const before = await forecastEvents('ACME Pool');

    const late = await as(request(server()).post(`/subscriptions/${id}/charges`))
      .send({ chargeDate: dayOf(today) })
      .expect(201);

    const settled = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 4);
    expect(late.body.expectedDate).toBe(dayOf(settled));
    expect(await nextOf(id)).toBe(dayOf(rolled));
    expect(await forecastEvents('ACME Pool')).toBe(before);
  });

  it("moves a weekly schedule once: today's payment after the sweep already moved today's charge on", async () => {
    const today = new Date();
    // The 6 AM sweep moved today's charge to a week from now; its bank row books today.
    const rolled = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7);
    const id = await subscribe('ACME Gym', 'weekly', rolled);
    const before = await forecastEvents('ACME Gym');

    await as(request(server()).post(`/subscriptions/${id}/charges`))
      .send({ chargeDate: dayOf(today) })
      .expect(201);

    expect(await nextOf(id)).toBe(dayOf(rolled));
    expect(await forecastEvents('ACME Gym')).toBe(before);
  });
});
