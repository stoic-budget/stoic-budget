import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { resetWorkspaceZoneCache } from '../../src/common/utils/workspace-time-zone.util';
import { SubscriptionsService } from '../../src/modules/subscriptions/subscriptions.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A charge due today stays on today until the day is over on the workspace's calendar; the daily
 * job moves the next charge on the day after (#2104), so the calendar feed, the reminder and the
 * forecast still show today's charge.
 */
describe('Subscription charge day (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `charge-day-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const keepDaysIn = async (timeZone: string) => {
    await dataSource.query(
      `UPDATE workspaces SET settings = COALESCE(settings, '{}'::jsonb) || jsonb_build_object('timeZone', $1::text) WHERE id = $2`,
      [timeZone, owner.workspaceId],
    );
    resetWorkspaceZoneCache();
  };
  /** The daily job as it runs at that instant. */
  const runJobAt = async (instant: string) => {
    resetWorkspaceZoneCache();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(instant) });
    try {
      await app.get(SubscriptionsService).updatePastDueNextDates();
    } finally {
      vi.useRealTimers();
      resetWorkspaceZoneCache();
    }
  };
  const create = async (vendorName: string, nextChargeDate: string) =>
    (
      await as(request(server()).post('/subscriptions'))
        .send({ vendorName, amount: 9.99, currency: 'EUR', frequency: 'monthly', nextChargeDate })
        .expect(201)
    ).body.id as string;
  const nextOf = async (id: string) =>
    (
      await dataSource.query(
        "SELECT to_char(next_charge_date, 'YYYY-MM-DD') AS next FROM subscriptions WHERE id = $1",
        [id],
      )
    )[0].next as string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    await keepDaysIn('UTC');
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('keeps the next charge on its day all day, and moves it the day after', async () => {
    const id = await create('ACME Stream', '2026-05-26');

    await runJobAt('2026-05-26T06:00:00Z');
    expect(await nextOf(id)).toBe('2026-05-26');
    await runJobAt('2026-05-26T23:00:00Z');
    expect(await nextOf(id)).toBe('2026-05-26');

    await runJobAt('2026-05-27T00:30:00Z');
    expect(await nextOf(id)).toBe('2026-06-26');
  });

  it('catches a stale date up to a charge that falls today, not past it', async () => {
    const id = await create('ACME Cloud', '2026-01-31');

    await runJobAt('2026-03-31T12:00:00Z');

    expect(await nextOf(id)).toBe('2026-03-31');
  });

  it("counts the charge day on the workspace's calendar, not the server's", async () => {
    const id = await create('ACME Radio', '2026-07-26');
    await keepDaysIn('America/Los_Angeles');
    try {
      // 06:00 UTC on the 27th is 23:00 on the 26th in Los Angeles: the charge day is not over.
      await runJobAt('2026-07-27T06:00:00Z');
      expect(await nextOf(id)).toBe('2026-07-26');

      await runJobAt('2026-07-28T06:00:00Z');
      expect(await nextOf(id)).toBe('2026-08-26');
    } finally {
      await keepDaysIn('UTC');
    }
  });

  it("counts the charge day on the workspace's calendar in a catch-up too", async () => {
    const id = await create('ACME Late Radio', '2026-01-30');
    await keepDaysIn('America/Los_Angeles');
    try {
      // 23:30 on 30 March in Los Angeles: the catch-up stops at the 30 March charge.
      await runJobAt('2026-03-31T06:30:00Z');
      const [row] = await dataSource.query(
        "SELECT to_char(next_charge_date, 'YYYY-MM-DD') AS next, to_char(last_charge_date, 'YYYY-MM-DD') AS last FROM subscriptions WHERE id = $1",
        [id],
      );
      expect(row).toEqual({ next: '2026-03-30', last: '2026-02-28' });
    } finally {
      await keepDaysIn('UTC');
    }
  });

  it('calls a charge due today still to come in the month widget, as the dashboard does', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const id = await create('ACME Month Plan', today);

    const month = await as(request(server()).get('/subscriptions/month-status')).expect(200);
    const item = month.body.items.find((row: { subscriptionId: string }) => row.subscriptionId === id);
    expect(item).toMatchObject({ paid: false, nextChargeDate: today, charges: { withoutPayment: 0, toCome: 1 } });

    const commitments = await as(request(server()).get('/dashboard/commitments')).expect(200);
    const items = commitments.body.items as Array<{ sourceId: string; date: string }>;
    expect(items.filter(entry => entry.sourceId === id)[0]?.date).toBe(today);
  });

  it('saves a sinking fund for the charge after today when created on the charge day', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const nextYear = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
    const created = await as(request(server()).post('/subscriptions'))
      .send({ vendorName: 'ACME Yearly Box', amount: 120, currency: 'EUR', frequency: 'annual', nextChargeDate: today })
      .expect(201);
    await as(request(server()).post(`/subscriptions/${created.body.id}/confirm`)).expect(201);

    const fund = await as(request(server()).post(`/subscriptions/${created.body.id}/sinking-fund`)).expect(200);

    const [goal] = await dataSource.query(
      "SELECT to_char(target_date, 'YYYY-MM-DD') AS target FROM goals WHERE id = $1",
      [fund.body.goalId],
    );
    expect(goal.target).toBe(nextYear);
    expect(fund.body.monthlySetAside).toBeLessThan(120);
  });

  it("keeps today's charge in the calendar feed once the daily job has run", async () => {
    const today = new Date().toISOString().slice(0, 10);
    await create('ACME Today Plan', today);

    await app.get(SubscriptionsService).updatePastDueNextDates();

    const feed = await as(request(server()).post('/calendar-feed')).send({}).expect(201);
    const text = (
      await request(server()).get(`/public/calendar/${feed.body.token}.ics`).expect(200)
    ).text.replace(/\r\n /g, '');
    const event = text
      .split('BEGIN:VEVENT\r\n')
      .find(block => block.includes('ACME Today Plan'));
    expect(event).toContain(`DTSTART;VALUE=DATE:${today.replace(/-/g, '')}`);
  });
});
