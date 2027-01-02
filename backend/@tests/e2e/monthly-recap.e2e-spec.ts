import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { MonthlyRecapService } from '../../src/modules/monthly-recap/monthly-recap.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** The opt-in recap of a month that has ended: sent once, only to who asked, never for an empty month. */
describe('Monthly recap (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let recap: MonthlyRecapService;
  let notifications: NotificationsService;
  const stamp = Date.now();
  const emails = { asked: `recap-asked-${stamp}@example.com`, quiet: `recap-quiet-${stamp}@example.com` };
  let asked: E2eAccount;
  let quiet: E2eAccount;

  // Now is the 2nd of next month, noon UTC; the month to recap is this one.
  const now = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 2, 12));
  const period = new Date().toISOString().slice(0, 7);

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const server = () => app.getHttpServer();

  async function book(account: E2eAccount, type: 'expense' | 'income', amount: number) {
    const column = type === 'expense' ? 'debit' : 'credit';
    await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          amount, ${column}, currency, is_verified)
       VALUES ($1, 'ACME Store', 'Wireless Buds', $2, $3, $4, $4, 'USD', true)`,
      [`${period}-10`, type, account.workspaceId, amount],
    );
  }

  const recapsOf = async (account: E2eAccount) =>
    (await as(account, request(server()).get('/notifications')).expect(200)).body.items.filter(
      (item: { type: string }) => item.type === 'monthly.recap',
    );

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    recap = moduleFixture.get(MonthlyRecapService);
    notifications = moduleFixture.get(NotificationsService);
    asked = await registerAccount(app, emails.asked, 'Member One');
    quiet = await registerAccount(app, emails.quiet, 'Member Two');
    await book(asked, 'income', 3000);
    await book(asked, 'expense', 1200);
    await book(quiet, 'expense', 50);
    await as(asked, request(server()).patch('/notifications/preferences'))
      .send({ channels: { monthlyRecap: { inApp: true } } })
      .expect(200);
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, emails.asked);
      await deleteUserByEmail(dataSource, emails.quiet);
    }
    await app.close();
  });

  it('is off until someone asks for it', async () => {
    const res = await as(quiet, request(server()).get('/notifications/preferences')).expect(200);
    expect(res.body.channels.monthlyRecap?.inApp ?? false).toBe(false);
  });

  it('sends once even when two sweeps run at the same time', async () => {
    await Promise.all([recap.sendDue(now), recap.sendDue(now)]);
    expect(await recapsOf(asked)).toHaveLength(1);
  });

  it('sends the month’s figures to who asked, once, and to nobody else', async () => {
    await recap.sendDue(now);
    const mine = await recapsOf(asked);
    expect(mine).toHaveLength(1);
    expect(mine[0].message).toContain('3,000');
    expect(mine[0].message).toContain('1,200');
    expect(await recapsOf(quiet)).toHaveLength(0);

    await recap.sendDue(now);
    expect(await recapsOf(asked)).toHaveLength(1);
  });

  it('does not send in the middle of a month', async () => {
    const other = await registerAccount(app, `recap-mid-${stamp}@example.com`, 'Member Three');
    try {
      await book(other, 'expense', 10);
      await as(other, request(server()).patch('/notifications/preferences'))
        .send({ channels: { monthlyRecap: { inApp: true } } })
        .expect(200);
      await recap.sendDue(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 15, 12)));
      expect(await recapsOf(other)).toHaveLength(0);
    } finally {
      await deleteUserByEmail(dataSource, `recap-mid-${stamp}@example.com`);
    }
  });

  it('skips a month with nothing counted', async () => {
    const empty = await registerAccount(app, `recap-empty-${stamp}@example.com`, 'Member Four');
    try {
      await as(empty, request(server()).patch('/notifications/preferences'))
        .send({ channels: { monthlyRecap: { inApp: true } } })
        .expect(200);
      await recap.sendDue(now);
      expect(await recapsOf(empty)).toHaveLength(0);
    } finally {
      await deleteUserByEmail(dataSource, `recap-empty-${stamp}@example.com`);
    }
  });

  it('follows a workspace month that starts on the 10th (#1891)', async () => {
    const email = `recap-tenth-${stamp}@example.com`;
    const tenth = await registerAccount(app, email, 'Member Five');
    const create = vi.spyOn(notifications, 'create');
    try {
      await as(tenth, request(server()).patch(`/workspaces/${tenth.workspaceId}`))
        .send({ monthStart: { kind: 'day', day: 10 } })
        .expect(200);
      // Booked on the 10th of this month: inside the workspace month "this month",
      // which runs from the 10th to the 9th of next month.
      await book(tenth, 'expense', 75);
      await as(tenth, request(server()).patch('/notifications/preferences'))
        .send({ channels: { monthlyRecap: { inApp: true } } })
        .expect(200);

      // The 2nd of next month is still inside that workspace month.
      await recap.sendDue(now);
      expect(await recapsOf(tenth)).toHaveLength(0);

      const year = now.getUTCFullYear();
      const month = now.getUTCMonth();
      await recap.sendDue(new Date(Date.UTC(year, month, 10, 8)));
      expect(await recapsOf(tenth)).toHaveLength(0);

      await recap.sendDue(new Date(Date.UTC(year, month, 10, 12)));
      expect(await recapsOf(tenth)).toHaveLength(1);
      const sent = create.mock.calls
        .map(([payload]) => payload)
        .filter(payload => payload.recipientId === tenth.userId);
      expect(sent).toHaveLength(1);
      expect(sent[0].messageParams.month).toEqual({
        kind: 'taxPeriod',
        start: `${period}-10`,
        end: new Date(Date.UTC(year, month, 9)).toISOString().slice(0, 10),
      });
    } finally {
      create.mockRestore();
      await deleteUserByEmail(dataSource, email);
    }
  });
});
