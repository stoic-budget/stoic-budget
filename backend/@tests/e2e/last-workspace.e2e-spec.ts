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
 * #1388: after the open workspace was deleted, or its member removed, every
 * sign-in opened it into a row of 403s. The stored id is cleared with the
 * delete, and sign-in answers it only while the membership exists.
 */
describe('Last open workspace (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const ownerEmail = `last-ws-owner-${stamp}@example.com`;
  const memberEmail = `last-ws-member-${stamp}@example.com`;
  let owner: E2eAccount;
  let member: E2eAccount;
  const server = () => app.getHttpServer();
  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`);
  const signIn = async (email: string) =>
    (
      await request(server())
        .post('/auth/login')
        .send({ email, password: 'Test123!@#' })
        .expect(200)
    ).body.user as { workspaceId: string | null; lastWorkspaceId: string | null };
  const storedLast = async (userId: string) =>
    (
      await dataSource.query('SELECT last_workspace_id FROM users WHERE id = $1', [userId])
    )[0].last_workspace_id as string | null;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, ownerEmail, 'Member One');
    member = await registerAccount(app, memberEmail, 'Member Two');
  });

  afterAll(async () => {
    await deleteUserByEmail(dataSource, memberEmail);
    await deleteUserByEmail(dataSource, ownerEmail);
    await app.close();
  });

  it('opens a remaining workspace after the open one was deleted', async () => {
    const created = await as(owner, request(server()).post('/workspaces'))
      .send({ name: 'Business Three' })
      .expect(201);
    const id = created.body.id as string;
    await as(owner, request(server()).post(`/workspaces/${id}/switch`)).expect(200);
    expect((await signIn(ownerEmail)).lastWorkspaceId).toBe(id);

    await as(owner, request(server()).delete(`/workspaces/${id}`)).expect(200);

    expect(await storedLast(owner.userId)).toBeNull();
    const user = await signIn(ownerEmail);
    expect(user.lastWorkspaceId).toBeNull();
    expect(user.workspaceId).toBe(owner.workspaceId);
  });

  it('does not reopen a workspace the user was removed from', async () => {
    await dataSource.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'member')`,
      [owner.workspaceId, member.userId],
    );
    await as(member, request(server()).post(`/workspaces/${owner.workspaceId}/switch`)).expect(
      200,
    );
    expect((await signIn(memberEmail)).lastWorkspaceId).toBe(owner.workspaceId);

    await as(
      owner,
      request(server()).delete(`/workspaces/${owner.workspaceId}/members/${member.userId}`),
    )
      .set('x-workspace-id', owner.workspaceId)
      .expect(200);

    expect(await storedLast(member.userId)).toBeNull();
    expect((await signIn(memberEmail)).lastWorkspaceId).toBeNull();
  });

  // Rows a delete left behind before the subscriber existed: sign-in still checks.
  it('ignores a stored id the user has no membership in', async () => {
    await dataSource.query('UPDATE users SET last_workspace_id = $1 WHERE id = $2', [
      owner.workspaceId,
      member.userId,
    ]);

    expect((await signIn(memberEmail)).lastWorkspaceId).toBeNull();
  });
});
