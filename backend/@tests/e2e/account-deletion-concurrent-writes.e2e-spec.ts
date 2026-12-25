import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { AddressRedactionSweep } from '../../src/modules/users/services/address-redaction-sweep';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** Each round races once; a deadlock does not show up every time. */
const ROUNDS = 5;
/** Audit entries the person leaving wrote in the shared workspace: enough for a redaction that lasts. */
const TRAIL = 20_000;

/**
 * An account deletion against a workspace deletion that rewrites the same audit rows
 * (`audit_events.workspace_id` is ON DELETE SET NULL). The address redaction runs after
 * the deletion commits, in short statements, so the two never deadlock into a 500 (#1877).
 */
describe('Deleting an account while a workspace it wrote in is deleted (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails: string[] = [];
  const account = (name: string) => {
    const email = `leaving-${stamp}-${emails.length}@example.com`;
    emails.push(email);
    return registerAccount(app, email, name);
  };
  const as = (who: E2eAccount, workspaceId: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${who.token}`).set('x-workspace-id', workspaceId);
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  /** Until some connection is rewriting audit rows: the redaction has started. */
  const redactionStarted = async () => {
    for (let i = 0; i < 400; i++) {
      const rows = await dataSource.query(
        `SELECT pid FROM pg_stat_activity
          WHERE state = 'active' AND pid <> pg_backend_pid()
            AND (query ILIKE 'UPDATE audit_events%' OR query ILIKE 'SELECT id FROM audit_events%')`,
      );
      if (rows.length > 0) return true;
      await wait(10);
    }
    return false;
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

  const noted = async (userId: string) => {
    const [user] = await dataSource.query(
      'SELECT email, deleted_at, pending_redaction_address FROM users WHERE id = $1',
      [userId],
    );
    emails.push(user.email);
    return user;
  };
  const deleteAccount = (who: E2eAccount) =>
    request(app.getHttpServer())
      .delete('/users/me')
      .set('Authorization', `Bearer ${who.token}`)
      .send({ currentPassword: 'Test123!@#' })
      .then(res => res);

  it.each(Array.from({ length: ROUNDS }, (_, i) => i + 1))('finishes both, with no 500, and leaves no address behind (round %i)', async () => {
    const owner = await account('Member One');
    const leaver = await account('Member Two');
    const shared = owner.workspaceId;
    await dataSource.query(
      'INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3)',
      [shared, leaver.userId, 'member'],
    );
    // As a person leaving does: their own workspace first, so the deletion is allowed.
    await as(leaver, leaver.workspaceId, request(app.getHttpServer()).delete(`/workspaces/${leaver.workspaceId}`)).expect(
      200,
    );
    await dataSource.query(
      `INSERT INTO audit_events (actor_type, actor_id, actor_label, entity_type, entity_id, action, workspace_id, created_at)
       SELECT 'user', $1, $2, 'workspace', $3, 'update', $3, now() - n * interval '1 second'
         FROM generate_series(1, $4) AS n`,
      [leaver.userId, leaver.email, shared, TRAIL],
    );

    const deletion = deleteAccount(leaver);
    expect(await redactionStarted()).toBe(true);
    const workspaceDeleted = await as(owner, shared, request(app.getHttpServer()).delete(`/workspaces/${shared}`));
    const deleted = await deletion;

    expect(deleted.status).toBe(200);
    expect(workspaceDeleted.status).toBe(200);
    const user = await noted(leaver.userId);
    expect(user.deleted_at).not.toBeNull();
    expect(user.pending_redaction_address).toBeNull();
    const [{ left }] = await dataSource.query(
      'SELECT count(*)::int AS left FROM audit_events WHERE actor_id = $1 AND actor_label = $2',
      [leaver.userId, leaver.email],
    );
    expect(left).toBe(0);
  });

  it('keeps the old address while rows are locked, and finishes from it later', async () => {
    const owner = await account('Member Three');
    const leaver = await account('Member Four');
    await dataSource.query('DELETE FROM workspaces WHERE id = $1', [leaver.workspaceId]);
    // An invitation event is matched by the address alone, which `users` no longer holds.
    const [{ id }] = await dataSource.query(
      `INSERT INTO audit_events (actor_type, actor_id, actor_label, entity_type, entity_id, action, workspace_id, meta)
       VALUES ('user', $1, 'Member Three', 'workspace', $2, 'update', $2, jsonb_build_object('email', $3::text)) RETURNING id`,
      [owner.userId, owner.workspaceId, leaver.email],
    );
    const address = async () => {
      const [row] = await dataSource.query(`SELECT meta ->> 'email' AS email FROM audit_events WHERE id = $1`, [id]);
      return row.email as string;
    };

    const holder = dataSource.createQueryRunner();
    await holder.connect();
    try {
      await holder.startTransaction();
      await holder.query('SELECT id FROM audit_events WHERE id = $1 FOR UPDATE', [id]);
      expect((await deleteAccount(leaver)).status).toBe(200);
      await holder.commitTransaction();
    } finally {
      await holder.release();
    }
    expect((await noted(leaver.userId)).pending_redaction_address).toBe(leaver.email);
    expect(await address()).toBe(leaver.email);

    await app.get(AddressRedactionSweep).run();

    const user = await noted(leaver.userId);
    expect(user.pending_redaction_address).toBeNull();
    expect(await address()).toBe(user.email);
  }, 40_000);
});
