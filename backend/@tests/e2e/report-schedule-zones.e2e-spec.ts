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
 * A report schedule goes out at 06:00 in its creator's zone, UTC on "Auto" (#1394): the list
 * names that zone on every row, and a new profile zone moves only that person's next runs.
 */
describe('Report schedule zones (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `schedule-zone-owner-${stamp}@example.com`,
    member: `schedule-zone-member-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let member: E2eAccount;

  const server = () => app.getHttpServer();
  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', owner.workspaceId);
  const schedule = (account: E2eAccount) =>
    as(account, request(server()).post('/reports/schedules'))
      .send({ templateId: 'pnl', format: 'pdf', cadence: 'daily', recipients: ['member-1@example.com'] })
      .expect(201);
  const list = async (): Promise<Array<{ id: string; nextRunAt: string; timeZone: string }>> =>
    (await as(owner, request(server()).get('/reports/schedules')).expect(200)).body;
  /** The wall-clock hour of an instant in a zone. */
  const hourIn = (instant: string, timeZone: string) =>
    new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(
      new Date(instant),
    );

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, emails.owner, 'Member One');
    member = await registerAccount(app, emails.member, 'Member Two');
    const invite = await as(
      owner,
      request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
    )
      .send({ email: member.email, role: 'admin' })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
  }, 120_000);

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) await deleteUserByEmail(dataSource, email);
    }
    await app?.close();
  });

  it('sends in UTC on "Auto", and moves only the next runs of whoever picks a zone', async () => {
    const own = (await schedule(owner)).body;
    const theirs = (await schedule(member)).body;
    expect(own.timeZone).toBe('UTC');
    expect(hourIn(own.nextRunAt, 'UTC')).toBe('06');

    await as(owner, request(server()).patch('/users/me/preferences'))
      .send({ timeZone: 'Asia/Tokyo' })
      .expect(200);

    const rows = new Map((await list()).map(row => [row.id, row]));
    expect(rows.get(own.id)).toMatchObject({ timeZone: 'Asia/Tokyo' });
    expect(hourIn(rows.get(own.id)?.nextRunAt ?? '', 'Asia/Tokyo')).toBe('06');
    // The other member's schedule keeps their zone and its time: it is theirs, not the owner's.
    expect(rows.get(theirs.id)).toMatchObject({ timeZone: 'UTC', nextRunAt: theirs.nextRunAt });
  });
});
