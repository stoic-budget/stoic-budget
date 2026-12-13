import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Workspace, WorkspaceKind } from '../../src/entities/workspace.entity';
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
  /**
   * Moves a schedule's next run to 06:00 UTC three days out, so a zone move east still lands
   * ahead of now whatever hour the suite runs at (a move that lands behind keeps the stored run).
   */
  const runInThreeDays = (id: string) =>
    dataSource.query(
      `UPDATE report_schedules
          SET next_run_at = (date_trunc('day', now() AT TIME ZONE 'UTC') + interval '3 days 6 hours') AT TIME ZONE 'UTC'
        WHERE id = $1`,
      [id],
    );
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
    await runInThreeDays(own.id);
    const stored = (await list()).find(row => row.id === own.id)?.nextRunAt ?? '';

    await as(owner, request(server()).patch('/users/me/preferences'))
      .send({ timeZone: 'Asia/Tokyo' })
      .expect(200);

    const rows = new Map((await list()).map(row => [row.id, row]));
    expect(rows.get(own.id)).toMatchObject({ timeZone: 'Asia/Tokyo' });
    // 06:00 in Tokyo on the same calendar day as before, nine hours earlier: the same period.
    expect(new Date(rows.get(own.id)?.nextRunAt ?? '').getTime()).toBe(
      new Date(stored).getTime() - 9 * 3_600_000,
    );
    // The other member's schedule keeps their zone and its time: it is theirs, not the owner's.
    expect(rows.get(theirs.id)).toMatchObject({ timeZone: 'UTC', nextRunAt: theirs.nextRunAt });
  });

  it('leaves a due schedule and a paused one as they are, from either place the zone is saved', async () => {
    const due = (await schedule(owner)).body;
    const paused = (await schedule(owner)).body;
    const ahead = (await schedule(owner)).body;
    // Due 20 minutes ago, not yet picked up by the hourly run: it must still go out.
    const dueAt = new Date(Date.now() - 20 * 60_000);
    await dataSource.query('UPDATE report_schedules SET next_run_at = $1 WHERE id = $2', [
      dueAt,
      due.id,
    ]);
    await as(owner, request(server()).patch(`/reports/schedules/${paused.id}`))
      .send({ isActive: false })
      .expect(200);
    const pausedAt = (await list()).find(row => row.id === paused.id)?.nextRunAt;

    // The onboarding form saves a zone too.
    await as(owner, request(server()).patch('/users/me/onboarding'))
      .send({ timeZone: 'America/New_York' })
      .expect(200);

    const rows = new Map((await list()).map(row => [row.id, row]));
    expect(new Date(rows.get(due.id)?.nextRunAt ?? '').getTime()).toBe(dueAt.getTime());
    expect(rows.get(paused.id)?.nextRunAt).toBe(pausedAt);
    expect(hourIn(rows.get(ahead.id)?.nextRunAt ?? '', 'America/New_York')).toBe('06');
  });

  it('leaves schedules in a past version and in a workspace the person has left as they are', async () => {
    const left = (await schedule(member)).body;
    const own = (
      await request(server())
        .post('/reports/schedules')
        .set('Authorization', `Bearer ${member.token}`)
        .set('x-workspace-id', member.workspaceId)
        .send({ templateId: 'pnl', format: 'pdf', cadence: 'daily', recipients: ['member-1@example.com'] })
        .expect(201)
    ).body;
    await runInThreeDays(left.id);
    await runInThreeDays(own.id);
    await dataSource.getRepository(Workspace).update(member.workspaceId, { kind: WorkspaceKind.VERSION });
    await dataSource.query('DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2', [
      owner.workspaceId,
      member.userId,
    ]);
    const nextRun = async (id: string) =>
      (await dataSource.query('SELECT next_run_at FROM report_schedules WHERE id = $1', [id]))[0]
        .next_run_at as Date;
    const before = [await nextRun(left.id), await nextRun(own.id)];

    await request(server())
      .patch('/users/me/preferences')
      .set('Authorization', `Bearer ${member.token}`)
      .send({ timeZone: 'Pacific/Auckland' })
      .expect(200);

    expect([await nextRun(left.id), await nextRun(own.id)]).toEqual(before);
  });
});
