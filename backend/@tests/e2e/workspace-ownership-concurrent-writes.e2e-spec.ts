import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { loadWorkspaceTimeZone } from '../../src/common/utils/workspace-time-zone.util';
import { Workspace } from '../../src/entities';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * A handover against the writes that can meet it: a removal, a role change, an account
 * deletion, a locale edit. Whichever comes first wins whole; the workspace always keeps exactly
 * one owner row, the one `owner_id` names (#1877).
 */
describe('Handing a workspace over while its members change (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails: string[] = [];
  const account = (name: string) => {
    const email = `handover-${stamp}-${emails.length}@example.com`;
    emails.push(email);
    return registerAccount(app, email, name);
  };

  const as = (account: E2eAccount, workspaceId: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', workspaceId);
  const handOver = (owner: E2eAccount, heir: E2eAccount) =>
    as(
      owner,
      owner.workspaceId,
      request(app.getHttpServer()).patch(`/workspaces/${owner.workspaceId}/members/${heir.userId}/role`),
    ).send({ role: 'owner' });
  const removal = (admin: E2eAccount, workspaceId: string, member: E2eAccount) =>
    as(admin, workspaceId, request(app.getHttpServer()).delete(`/workspaces/${workspaceId}/members/${member.userId}`));
  const changeRole = (admin: E2eAccount, workspaceId: string, member: E2eAccount, role: string) =>
    as(
      admin,
      workspaceId,
      request(app.getHttpServer()).patch(`/workspaces/${workspaceId}/members/${member.userId}/role`),
    ).send({ role });
  const join = (workspaceId: string, member: E2eAccount, role = 'member') =>
    dataSource.query('INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3)', [
      workspaceId,
      member.userId,
      role,
    ]);
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  /** owner_id and every member row's role and locale. */
  const state = async (workspaceId: string) => {
    const [workspace] = await dataSource.query('SELECT owner_id FROM workspaces WHERE id = $1', [workspaceId]);
    const rows: Array<{ user_id: string; role: string; locale: string | null }> = await dataSource.query(
      'SELECT user_id, role, locale FROM workspace_members WHERE workspace_id = $1',
      [workspaceId],
    );
    return {
      ownerId: workspace.owner_id as string,
      owners: rows.filter(row => row.role === 'owner').map(row => row.user_id),
      row: (member: E2eAccount) => rows.find(row => row.user_id === member.userId),
    };
  };
  /** Runs `work` while every `timing` write on `table` matching `condition` sleeps two seconds. */
  const whileSlow = async <T>(
    table: string,
    timing: string,
    condition: string,
    work: () => Promise<T>,
  ): Promise<T> => {
    await dataSource.query(`CREATE OR REPLACE FUNCTION e2e_slow_write() RETURNS trigger AS $$ BEGIN
      IF ${condition} THEN PERFORM pg_sleep(2); END IF;
      RETURN COALESCE(NEW, OLD); END $$ LANGUAGE plpgsql`);
    await dataSource.query(
      `CREATE TRIGGER e2e_slow_write ${timing} ON ${table} FOR EACH ROW EXECUTE FUNCTION e2e_slow_write()`,
    );
    try {
      return await work();
    } finally {
      await dataSource.query(`DROP TRIGGER e2e_slow_write ON ${table}`);
      await dataSource.query('DROP FUNCTION e2e_slow_write()');
    }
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

  it('refuses a handover to a member an admin removed first; the owner keeps the workspace', async () => {
    const owner = await account('Member One');
    const heir = await account('Member Two');
    const admin = await account('Member Three');
    await join(owner.workspaceId, heir);
    await join(owner.workspaceId, admin, 'admin');

    const [removed, handedOver] = await whileSlow(
      'workspace_members',
      'BEFORE DELETE',
      `OLD.user_id = '${heir.userId}'`,
      () => Promise.all([removal(admin, owner.workspaceId, heir), wait(500).then(() => handOver(owner, heir))]),
    );

    expect(removed.status).toBe(200);
    expect(handedOver.status).toBe(404);
    expect(handedOver.body.error.code).toBe('MEMBER_NOT_FOUND');
    const after = await state(owner.workspaceId);
    expect(after.ownerId).toBe(owner.userId);
    expect(after.owners).toEqual([owner.userId]);
    expect(after.row(heir)).toBeUndefined();
  });

  it('refuses to remove the member a handover in progress makes owner', async () => {
    const owner = await account('Member Four');
    const heir = await account('Member Five');
    const admin = await account('Member Six');
    await join(owner.workspaceId, heir);
    await join(owner.workspaceId, admin, 'admin');

    const [handedOver, removed] = await whileSlow(
      'workspaces',
      'BEFORE UPDATE',
      `NEW.id = '${owner.workspaceId}'`,
      () => Promise.all([handOver(owner, heir), wait(600).then(() => removal(admin, owner.workspaceId, heir))]),
    );

    expect(handedOver.status).toBe(200);
    expect(removed.status).toBe(403);
    expect(removed.body.error.code).toBe('MEMBER_CANNOT_REMOVE_OWNER');
    const after = await state(owner.workspaceId);
    expect(after.ownerId).toBe(heir.userId);
    expect(after.owners).toEqual([heir.userId]);
  });

  it.each([
    ['the workspace names the heir', 'workspaces', "NEW.id = '{workspace}'"],
    ['the heir is made owner', 'workspace_members', "NEW.role = 'owner'"],
  ])('refuses a role change for the member a handover in progress makes owner (slow while %s)', async (_, table, condition) => {
    const owner = await account('Member Eleven');
    const heir = await account('Member Twelve');
    const admin = await account('Member Thirteen');
    await join(owner.workspaceId, heir);
    await join(owner.workspaceId, admin, 'admin');

    const [handedOver, changed] = await whileSlow(
      table,
      'BEFORE UPDATE',
      condition.replace('{workspace}', owner.workspaceId),
      () =>
        Promise.all([
          handOver(owner, heir),
          wait(600).then(() => changeRole(admin, owner.workspaceId, heir, 'viewer')),
        ]),
    );

    expect(handedOver.status).toBe(200);
    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe('MEMBER_ROLE_CHANGED_MEANWHILE');
    const after = await state(owner.workspaceId);
    expect(after.ownerId).toBe(heir.userId);
    expect(after.owners).toEqual([heir.userId]);
    expect(after.row(owner)?.role).toBe('admin');
  });

  it('refuses a permission change for the member a handover in progress makes owner', async () => {
    const owner = await account('Member Fourteen');
    const heir = await account('Member Fifteen');
    const admin = await account('Member Sixteen');
    await join(owner.workspaceId, heir);
    await join(owner.workspaceId, admin, 'admin');
    const changePermissions = () =>
      as(
        admin,
        owner.workspaceId,
        request(app.getHttpServer()).patch(`/workspaces/${owner.workspaceId}/members/${heir.userId}/permissions`),
      ).send({ permissions: { canEditStatements: true } });

    const [handedOver, changed] = await whileSlow(
      'workspaces',
      'BEFORE UPDATE',
      `NEW.id = '${owner.workspaceId}'`,
      () => Promise.all([handOver(owner, heir), wait(600).then(changePermissions)]),
    );

    expect(handedOver.status).toBe(200);
    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe('MEMBER_ROLE_CHANGED_MEANWHILE');
    const after = await state(owner.workspaceId);
    expect(after.ownerId).toBe(heir.userId);
    expect(after.owners).toEqual([heir.userId]);
    const [row] = await dataSource.query(
      'SELECT permissions FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, heir.userId],
    );
    expect(row.permissions).toBeNull();
  });

  it('refuses a handover to a member whose account deletion came first, without a deadlock', async () => {
    const owner = await account('Member Seven');
    const heir = await account('Member Eight');
    await join(owner.workspaceId, heir);

    // The two statements of forgetDeletedAccount's transaction a handover meets, in its
    // order; the handover starts after the first, while the member row is taken.
    const deletion = dataSource.createQueryRunner();
    await deletion.connect();
    let handedOver: request.Response;
    try {
      await deletion.startTransaction();
      await deletion.query(`DELETE FROM workspace_members WHERE user_id = $1 AND role <> 'owner'`, [heir.userId]);
      const pending = handOver(owner, heir).then(res => res);
      await wait(600);
      // The address too: a key column, so without the member lock first this update
      // and the handover's write of owner_id would deadlock.
      const placeholder = `deleted:${stamp}-${heir.userId}`;
      emails.push(placeholder);
      await deletion.query(
        `UPDATE users SET email = $2, name = 'Deleted user', deleted_at = now() WHERE id = $1`,
        [heir.userId, placeholder],
      );
      await deletion.commitTransaction();
      handedOver = await pending;
    } finally {
      await deletion.release();
    }

    expect(handedOver.status).toBe(404);
    expect(handedOver.body.error.code).toBe('MEMBER_NOT_FOUND');
    const after = await state(owner.workspaceId);
    expect(after.ownerId).toBe(owner.userId);
    expect(after.owners).toEqual([owner.userId]);
  });

  it('refuses an account deletion that starts mid-handover; the heir stays a live owner', async () => {
    const owner = await account('Member Nine');
    const heir = await account('Member Ten');
    await join(owner.workspaceId, heir);
    // As a person leaving does: their own workspace first, so the deletion's first check passes.
    await as(heir, heir.workspaceId, request(app.getHttpServer()).delete(`/workspaces/${heir.workspaceId}`)).expect(
      200,
    );
    // That left them without a home workspace, and a deletion logs its entry only in
    // one: point it at the shared workspace, so an entry written too early would show.
    await dataSource.query('UPDATE users SET workspace_id = $2 WHERE id = $1', [heir.userId, owner.workspaceId]);
    // Something the heir did, signed with their address: a deletion would redact it.
    const [{ id: traceId }] = await dataSource.query(
      `INSERT INTO audit_events (actor_type, actor_id, actor_label, entity_type, entity_id, action)
       VALUES ('user', $1, $2, 'user', $1, 'update') RETURNING id`,
      [heir.userId, heir.email],
    );
    const deleteAccount = () =>
      request(app.getHttpServer())
        .delete('/users/me')
        .set('Authorization', `Bearer ${heir.token}`)
        .send({ currentPassword: 'Test123!@#' });

    const [handedOver, deleted] = await whileSlow(
      'workspaces',
      'BEFORE UPDATE',
      `NEW.id = '${owner.workspaceId}'`,
      () => Promise.all([handOver(owner, heir), wait(600).then(deleteAccount)]),
    );

    expect(handedOver.status).toBe(200);
    expect(deleted.status).toBe(409);
    expect(deleted.body.error.code).toBe('USER_DELETE_ONLY_OWNER');
    const after = await state(owner.workspaceId);
    expect(after.ownerId).toBe(heir.userId);
    expect(after.owners).toEqual([heir.userId]);
    const [named] = await dataSource.query('SELECT deleted_at FROM users WHERE id = $1', [after.ownerId]);
    expect(named.deleted_at).toBeNull();
    // The refused deletion left no trace: no "account deleted" entry, no redacted label.
    const logged = await dataSource.query(
      `SELECT actor_label FROM audit_events WHERE entity_type = 'user' AND entity_id = $1 AND action = 'delete'`,
      [heir.userId],
    );
    expect(logged).toEqual([]);
    const [signed] = await dataSource.query('SELECT actor_label FROM audit_events WHERE id = $1', [traceId]);
    expect(signed.actor_label).toBe(heir.email);
  });

  it('keeps locale edits made while a handover waits for the workspace', async () => {
    const owner = await account('Member Eleven');
    const heir = await account('Member Twelve');
    await join(owner.workspaceId, heir);

    // Holds the workspace row, so the handover reads both members and then waits.
    const holder = dataSource.createQueryRunner();
    await holder.connect();
    let handedOver: request.Response;
    try {
      await holder.startTransaction();
      await holder.query('SELECT id FROM workspaces WHERE id = $1 FOR UPDATE', [owner.workspaceId]);
      const pending = handOver(owner, heir).then(res => res);
      await wait(600);
      await dataSource.query(`UPDATE workspace_members SET locale = 'de' WHERE workspace_id = $1 AND user_id = $2`, [
        owner.workspaceId,
        heir.userId,
      ]);
      await dataSource.query(`UPDATE workspace_members SET locale = 'fr' WHERE workspace_id = $1 AND user_id = $2`, [
        owner.workspaceId,
        owner.userId,
      ]);
      await holder.commitTransaction();
      handedOver = await pending;
    } finally {
      await holder.release();
    }

    expect(handedOver.status).toBe(200);
    const after = await state(owner.workspaceId);
    expect(after.row(heir)).toMatchObject({ role: 'owner', locale: 'de' });
    expect(after.row(owner)).toMatchObject({ role: 'admin', locale: 'fr' });
  });

  it("moves the workspace's day to the new owner's time zone right away", async () => {
    const owner = await account('Member Thirteen');
    const heir = await account('Member Fourteen');
    await join(owner.workspaceId, heir);
    await dataSource.query(
      `UPDATE workspaces SET settings = COALESCE(settings, '{}'::jsonb) - 'timeZone' WHERE id = $1`,
      [owner.workspaceId],
    );
    await dataSource.query(`UPDATE users SET time_zone = 'Europe/Berlin' WHERE id = $1`, [owner.userId]);
    await dataSource.query(`UPDATE users SET time_zone = 'Pacific/Kiritimati' WHERE id = $1`, [heir.userId]);
    const workspaces = app.get(getRepositoryToken(Workspace));

    expect(await loadWorkspaceTimeZone(workspaces, owner.workspaceId)).toBe('Europe/Berlin');
    await handOver(owner, heir).expect(200);
    expect(await loadWorkspaceTimeZone(workspaces, owner.workspaceId)).toBe('Pacific/Kiritimati');
  });

  it.each([
    ['a rename', 'patch', '', { name: 'Renamed Workspace' }],
    ['the favourite star', 'patch', '/favorite', {}],
  ] as const)('keeps the new owner when %s meets a handover', async (_what, method, path, body) => {
    const owner = await account('Member Fifteen');
    const heir = await account('Member Sixteen');
    await join(owner.workspaceId, heir);
    const url = `/workspaces/${owner.workspaceId}${path}`;

    // The edit reads the workspace while the handover is writing it, then waits to write.
    const [handedOver, edited] = await whileSlow(
      'workspaces',
      'BEFORE UPDATE',
      `NEW.id = '${owner.workspaceId}' AND NEW.owner_id IS DISTINCT FROM OLD.owner_id`,
      () =>
        Promise.all([
          handOver(owner, heir),
          wait(500).then(() => as(owner, owner.workspaceId, request(app.getHttpServer())[method](url)).send(body)),
        ]),
    );

    expect(handedOver.status).toBe(200);
    expect(edited.status).toBeLessThan(300);
    const after = await state(owner.workspaceId);
    expect(after.ownerId).toBe(heir.userId);
    expect(after.owners).toEqual([heir.userId]);
  });
});
