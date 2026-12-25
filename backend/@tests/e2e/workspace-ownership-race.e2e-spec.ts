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

/** Two handovers at once: one wins, the other is refused, never two owners (#1877). */
describe('Handing a workspace over twice at once (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = ['owner', 'heir-a', 'heir-b', 'single-owner', 'single-heir'].map(
    who => `race-${who}-${stamp}@example.com`,
  );

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const handOver = (owner: E2eAccount, heir: E2eAccount) =>
    as(owner, request(app.getHttpServer()).patch(`/workspaces/${owner.workspaceId}/members/${heir.userId}/role`)).send({
      role: 'owner',
    });
  const join = (workspaceId: string, account: E2eAccount) =>
    dataSource.query(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'member')`, [
      workspaceId,
      account.userId,
    ]);
  const roles = async (workspaceId: string) => {
    const [workspace] = await dataSource.query('SELECT owner_id FROM workspaces WHERE id = $1', [workspaceId]);
    const rows: Array<{ user_id: string; role: string }> = await dataSource.query(
      'SELECT user_id, role FROM workspace_members WHERE workspace_id = $1',
      [workspaceId],
    );
    return { ownerId: workspace.owner_id as string, roleOf: new Map(rows.map(row => [row.user_id, row.role])) };
  };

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

  it('lets one of two simultaneous handovers win and refuses the other with 409', async () => {
    const [owner, heirA, heirB] = await Promise.all(
      emails.slice(0, 3).map((email, i) => registerAccount(app, email, `Member ${i + 1}`)),
    );
    await join(owner.workspaceId, heirA);
    await join(owner.workspaceId, heirB);
    // Each handover's write to the workspace row waits two seconds, so the second
    // request reads the workspace while the first one is still inside its transaction.
    await dataSource.query(`CREATE OR REPLACE FUNCTION e2e_slow_handover() RETURNS trigger AS $$ BEGIN
      IF NEW.id = '${owner.workspaceId}' THEN PERFORM pg_sleep(2); END IF;
      RETURN NEW; END $$ LANGUAGE plpgsql`);
    await dataSource.query(
      'CREATE TRIGGER e2e_slow_handover BEFORE UPDATE ON workspaces FOR EACH ROW EXECUTE FUNCTION e2e_slow_handover()',
    );
    let responses: request.Response[];
    try {
      responses = await Promise.all([handOver(owner, heirA), handOver(owner, heirB)]);
    } finally {
      await dataSource.query('DROP TRIGGER e2e_slow_handover ON workspaces');
      await dataSource.query('DROP FUNCTION e2e_slow_handover()');
    }

    expect(responses.map(res => res.status).sort()).toEqual([200, 409]);
    const refused = responses.find(res => res.status === 409);
    expect(refused?.body.error.code).toBe('WORKSPACE_OWNERSHIP_ALREADY_TRANSFERRED');

    const { ownerId, roleOf } = await roles(owner.workspaceId);
    const owners = [...roleOf].filter(([, role]) => role === 'owner').map(([userId]) => userId);
    expect(owners).toEqual([ownerId]);
    expect([heirA.userId, heirB.userId]).toContain(ownerId);
    expect(roleOf.get(owner.userId)).toBe('admin');
    const loser = ownerId === heirA.userId ? heirB : heirA;
    expect(roleOf.get(loser.userId)).toBe('member');
  });

  it('still hands a workspace over when one handover comes alone', async () => {
    const owner = await registerAccount(app, emails[3], 'Member Four');
    const heir = await registerAccount(app, emails[4], 'Member Five');
    await join(owner.workspaceId, heir);

    const res = await handOver(owner, heir).expect(200);
    expect(res.body.role).toBe('owner');

    const { ownerId, roleOf } = await roles(owner.workspaceId);
    expect(ownerId).toBe(heir.userId);
    expect(roleOf.get(heir.userId)).toBe('owner');
    expect(roleOf.get(owner.userId)).toBe('admin');
  });
});
