import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { resolveUploadsDir } from '../../src/common/utils/uploads.util';
import { RemoveDeletedAccountsFromWorkspaces1796254000000 } from '../../src/migrations/1796254000000-RemoveDeletedAccountsFromWorkspaces';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** A deleted workspace takes its files; a deleted account frees its e-mail (#642). */
describe('Deleting a workspace and an account (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const email = `deleted-again-${stamp}@example.com`;
  const otherEmail = `deleted-other-${stamp}@example.com`;
  const ownerEmail = `deleted-owner-${stamp}@example.com`;
  const leftEmail = `deleted-left-${stamp}@example.com`;
  const hostEmail = `deleted-host-${stamp}@example.com`;
  const goneEmail = `deleted-gone-${stamp}@example.com`;
  const keeperEmail = `deleted-keeper-${stamp}@example.com`;
  const ghostEmail = `deleted-ghost-${stamp}@example.com`;
  const wholeOwnerEmail = `deleted-whole-owner-${stamp}@example.com`;
  const wholeHeirEmail = `deleted-whole-heir-${stamp}@example.com`;
  const halfHostEmail = `deleted-half-host-${stamp}@example.com`;
  const halfNamedEmail = `deleted-half-named-${stamp}@example.com`;
  const aloneEmail = `deleted-alone-${stamp}@example.com`;
  const besideEmail = `deleted-beside-${stamp}@example.com`;
  let member: E2eAccount;
  let other: E2eAccount;

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const server = () => app.getHttpServer();
  const exists = (file: string) =>
    fs.access(file).then(
      () => true,
      () => false,
    );
  /** A statement of the account's workspace whose file is `file` on disk. */
  const statementOn = async (account: E2eAccount, file: string, amount: string): Promise<void> => {
    const categories = await as(account, request(server()).get('/categories?type=expense')).expect(200);
    const statement = await as(account, request(server()).post('/statements/manual-expense'))
      .field('amount', amount)
      .field('currency', 'EUR')
      .field('merchant', 'ACME Store')
      .field('categoryId', categories.body[0].id)
      .field('date', '2026-10-05')
      .expect(201);
    await dataSource.query('UPDATE statements SET file_path = $1 WHERE id = $2', [file, statement.body.id]);
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    member = await registerAccount(app, email, 'Member One');
    other = await registerAccount(app, otherEmail, 'Member Two');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
      await deleteUserByEmail(dataSource, otherEmail);
      await deleteUserByEmail(dataSource, ownerEmail);
      await deleteUserByEmail(dataSource, leftEmail);
      await deleteUserByEmail(dataSource, hostEmail);
      await deleteUserByEmail(dataSource, goneEmail);
      await deleteUserByEmail(dataSource, keeperEmail);
      await deleteUserByEmail(dataSource, ghostEmail);
      for (const address of [wholeOwnerEmail, wholeHeirEmail, halfHostEmail, halfNamedEmail]) {
        await deleteUserByEmail(dataSource, address);
      }
      await deleteUserByEmail(dataSource, aloneEmail);
      await deleteUserByEmail(dataSource, besideEmail);
    }
    await app.close();
  });

  it("removes the workspace's statement files, but not one another workspace still reads", async () => {
    const dir = path.join(resolveUploadsDir(), `e2e-642-${stamp}`);
    await fs.mkdir(dir, { recursive: true });
    const own = path.join(dir, 'own.pdf');
    const shared = path.join(dir, 'shared.pdf');
    await fs.writeFile(own, 'own statement');
    await fs.writeFile(shared, 'shared statement');
    await statementOn(member, own, '12');
    await statementOn(member, shared, '13');
    // A copy of a past version reads the same file.
    await statementOn(other, shared, '14');

    await as(member, request(server()).delete(`/workspaces/${member.workspaceId}`)).expect(200);

    await expect.poll(() => exists(own)).toBe(false);
    expect(await exists(shared)).toBe(true);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("takes a deleted account out of the workspaces it was in; it can't be made owner (#1779, #1855)", async () => {
    const owner = await registerAccount(app, ownerEmail, 'Member Three');
    const left = await registerAccount(app, leftEmail, 'Member Four');
    await dataSource.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'viewer')`,
      [owner.workspaceId, left.userId],
    );
    const members = async () =>
      (await as(owner, request(server()).get(`/workspaces/${owner.workspaceId}`)).expect(200)).body
        .members as Array<{ userId?: string; id?: string }>;
    expect(await members()).toHaveLength(2);

    // As in #1779: the person deletes their own workspace, then the account.
    await as(left, request(server()).delete(`/workspaces/${left.workspaceId}`)).expect(200);
    await request(server())
      .delete('/users/me')
      .set('Authorization', `Bearer ${left.token}`)
      .send({ currentPassword: 'Test123!@#' })
      .expect(200);

    expect(await members()).toHaveLength(1);
    const handover = await as(
      owner,
      request(server()).patch(`/workspaces/${owner.workspaceId}/members/${left.userId}/role`),
    )
      .send({ role: 'owner' })
      .expect(404);
    expect(handover.body.error.code).toBe('MEMBER_NOT_FOUND');
    const [workspace] = await dataSource.query('SELECT owner_id FROM workspaces WHERE id = $1', [
      owner.workspaceId,
    ]);
    expect(workspace.owner_id).toBe(owner.userId);
  });

  it('refuses to hand a workspace to a row whose account is gone, and changes nothing (#1855)', async () => {
    const owner = await registerAccount(app, keeperEmail, 'Member Seven');
    const ghost = await registerAccount(app, ghostEmail, 'Member Eight');
    await dataSource.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'member')`,
      [owner.workspaceId, ghost.userId],
    );
    // A row left by a deletion from before this release.
    await dataSource.query('UPDATE users SET deleted_at = now() WHERE id = $1', [ghost.userId]);

    const handover = await as(
      owner,
      request(server()).patch(`/workspaces/${owner.workspaceId}/members/${ghost.userId}/role`),
    )
      .send({ role: 'owner' })
      .expect(404);
    expect(handover.body.error.code).toBe('MEMBER_NOT_FOUND');
    const [workspace] = await dataSource.query('SELECT owner_id FROM workspaces WHERE id = $1', [
      owner.workspaceId,
    ]);
    expect(workspace.owner_id).toBe(owner.userId);
    const [kept] = await dataSource.query(
      'SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, owner.userId],
    );
    expect(kept.role).toBe('owner');
  });

  it('hands a workspace over all or not at all (#1855)', async () => {
    const owner = await registerAccount(app, wholeOwnerEmail, 'Member Nine');
    const heir = await registerAccount(app, wholeHeirEmail, 'Member Ten');
    await dataSource.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'member')`,
      [owner.workspaceId, heir.userId],
    );
    // The third write, promoting the heir, fails; the two before it must not stay.
    await dataSource.query(`CREATE OR REPLACE FUNCTION e2e_fail_heir() RETURNS trigger AS $$ BEGIN
      IF NEW.role = 'owner' AND NEW.user_id = '${heir.userId}' THEN RAISE EXCEPTION 'third write fails'; END IF;
      RETURN NEW; END $$ LANGUAGE plpgsql`);
    await dataSource.query(
      'CREATE TRIGGER e2e_fail_heir BEFORE UPDATE ON workspace_members FOR EACH ROW EXECUTE FUNCTION e2e_fail_heir()',
    );
    try {
      await as(owner, request(server()).patch(`/workspaces/${owner.workspaceId}/members/${heir.userId}/role`))
        .send({ role: 'owner' })
        .expect(500);
    } finally {
      await dataSource.query('DROP TRIGGER e2e_fail_heir ON workspace_members');
      await dataSource.query('DROP FUNCTION e2e_fail_heir()');
    }

    const [workspace] = await dataSource.query('SELECT owner_id FROM workspaces WHERE id = $1', [
      owner.workspaceId,
    ]);
    expect(workspace.owner_id).toBe(owner.userId);
    const owners = await dataSource.query(
      `SELECT user_id FROM workspace_members WHERE workspace_id = $1 AND role = 'owner'`,
      [owner.workspaceId],
    );
    expect(owners).toEqual([{ user_id: owner.userId }]);
  });

  it('keeps the row of the user a half-done handover named owner (#1855)', async () => {
    const host = await registerAccount(app, halfHostEmail, 'Member Eleven');
    const named = await registerAccount(app, halfNamedEmail, 'Member Twelve');
    await dataSource.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'viewer')`,
      [host.workspaceId, named.userId],
    );
    // What a handover that failed on its third write left before this release.
    await dataSource.query('UPDATE users SET deleted_at = now() WHERE id = $1', [named.userId]);
    await dataSource.query('UPDATE workspaces SET owner_id = $1 WHERE id = $2', [named.userId, host.workspaceId]);

    const runner = dataSource.createQueryRunner();
    await new RemoveDeletedAccountsFromWorkspaces1796254000000().up(runner);
    await runner.release();

    const rows = await dataSource.query(
      'SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [host.workspaceId, named.userId],
    );
    expect(rows).toEqual([{ role: 'viewer' }]);
  });

  it('removes the memberships deleted accounts kept from before, but not an owner row', async () => {
    const host = await registerAccount(app, hostEmail, 'Member Five');
    const gone = await registerAccount(app, goneEmail, 'Member Six');
    await dataSource.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'member')`,
      [host.workspaceId, gone.userId],
    );
    // An account deleted before this release: soft-deleted, its rows left in place.
    await dataSource.query('UPDATE users SET deleted_at = now() WHERE id = $1', [gone.userId]);

    const runner = dataSource.createQueryRunner();
    await new RemoveDeletedAccountsFromWorkspaces1796254000000().up(runner);
    await runner.release();

    const rows = await dataSource.query(
      'SELECT workspace_id, role FROM workspace_members WHERE user_id = $1 ORDER BY role',
      [gone.userId],
    );
    expect(rows).toEqual([{ workspace_id: gone.workspaceId, role: 'owner' }]);
  });

  it('tells an owner left alone, beside a member whose account is gone, to delete the workspace (#1783)', async () => {
    const owner = await registerAccount(app, aloneEmail, 'Member Thirteen');
    const left = await registerAccount(app, besideEmail, 'Member Fourteen');
    await dataSource.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'member')`,
      [owner.workspaceId, left.userId],
    );
    const deleteOwner = () =>
      request(server())
        .delete('/users/me')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ currentPassword: 'Test123!@#' });

    // While the member is there, there is someone to hand the workspace to.
    const shared = await deleteOwner().expect(409);
    expect(shared.body.error.code).toBe('USER_DELETE_ONLY_OWNER');

    await dataSource.query('UPDATE users SET deleted_at = now() WHERE id = $1', [left.userId]);
    const alone = await deleteOwner().expect(409);
    expect(alone.body.error.code).toBe('USER_DELETE_ONLY_MEMBER');
  });

  it('forgets a deleted account, so the same e-mail registers again', async () => {
    await request(server())
      .delete('/users/me')
      .set('Authorization', `Bearer ${member.token}`)
      .send({ currentPassword: 'Test123!@#' })
      .expect(200);

    const [gone] = await dataSource.query(
      'SELECT email, name, deleted_at FROM users WHERE id = $1',
      [member.userId],
    );
    expect(gone.name).toBe('Deleted user');
    expect(gone.email).toMatch(/^deleted:/);
    expect(gone.deleted_at).not.toBeNull();

    const again = await registerAccount(app, email, 'Member One');
    expect(again.userId).not.toBe(member.userId);
  });
});
