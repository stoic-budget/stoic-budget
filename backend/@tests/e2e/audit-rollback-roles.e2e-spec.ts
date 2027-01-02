import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource, In } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Transaction, TransferPairSource } from '../../src/entities/transaction.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * Rollback in the activity log belongs to the workspace's owner and its admins,
 * by the role they hold in that workspace (#1774): an owner whose account is a
 * plain user rolls back a deleted transaction and gets it back as it was.
 * Members and viewers are refused in plain words, another workspace's entry is
 * not found, and a read-only API key cannot write through it.
 */
describe('Activity log rollback by workspace role (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `rollback-owner-${stamp}@example.com`,
    admin: `rollback-admin-${stamp}@example.com`,
    member: `rollback-member-${stamp}@example.com`,
    viewer: `rollback-viewer-${stamp}@example.com`,
    outsider: `rollback-outsider-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let admin: E2eAccount;
  let member: E2eAccount;
  let viewer: E2eAccount;
  let outsider: E2eAccount;
  let categoryId: string;

  const server = () => app.getHttpServer();
  /** A request in the owner's workspace, as `account`. */
  const as = (req: request.Test, account = owner) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', owner.workspaceId);
  const rows = () => dataSource.getRepository(Transaction);
  const row = (id: string) => rows().findOneBy({ id });
  const rollback = (eventId: string, account = owner) =>
    as(request(server()).post(`/audit-events/${eventId}/rollback`), account);

  async function book(merchant: string, amount: string): Promise<string> {
    const statement = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', amount)
      .field('currency', 'EUR')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', '2026-07-03')
      .expect(201);
    return (await rows().findOneByOrFail({ statementId: statement.body.id })).id;
  }

  /** Deletes the row as the owner and answers its delete entry. */
  async function deleteRow(id: string): Promise<string> {
    await as(request(server()).delete(`/transactions/${id}`)).expect(204);
    const [event] = await dataSource.query(
      `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'delete'
        ORDER BY created_at DESC LIMIT 1`,
      [id],
    );
    return event.id;
  }

  async function join(account: E2eAccount, role: string): Promise<void> {
    const invite = await as(request(server()).post(`/workspaces/${owner.workspaceId}/invitations`))
      .send({ email: account.email, role, permissions: { canEditStatements: true } })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${account.token}`)
      .expect(200);
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);

    owner = await registerAccount(app, emails.owner, 'Member One');
    admin = await registerAccount(app, emails.admin, 'Member Two');
    member = await registerAccount(app, emails.member, 'Member Three');
    viewer = await registerAccount(app, emails.viewer, 'Member Four');
    outsider = await registerAccount(app, emails.outsider, 'Member Five');
    await join(admin, 'admin');
    await join(member, 'member');
    await join(viewer, 'viewer');
    categoryId = (await as(request(server()).get('/categories?type=expense')).expect(200)).body[0]
      .id;
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) {
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app.close();
  });

  it('lets an owner who is no server admin roll back a delete: the split part comes back whole', async () => {
    const [{ role }] = await dataSource.query('SELECT role FROM users WHERE id = $1', [
      owner.userId,
    ]);
    expect(role).toBe('user');
    const whole = await book('ACME Store - Wireless Buds', '30.00');
    await as(request(server()).post(`/transactions/${whole}/split`))
      .send({ parts: [{ amount: 12.5 }, { amount: 17.5 }] })
      .expect(200);
    const { statementId } = await rows().findOneByOrFail({ id: whole });
    const [kept, gone] = await rows().find({
      where: { statementId: statementId ?? '' },
      order: { splitIndex: 'ASC' },
    });
    const eventId = await deleteRow(gone.id);
    expect(await row(gone.id)).toBeNull();

    const undone = await rollback(eventId).expect(201);

    expect(undone.body).toMatchObject({ success: true });
    const back = await rows().findOneByOrFail({ id: gone.id });
    expect(Number(back.amount)).toBe(Number(gone.amount));
    expect(back).toMatchObject({
      categoryId: gone.categoryId,
      counterpartyName: gone.counterpartyName,
      statementId: gone.statementId,
      splitGroupId: kept.splitGroupId,
      splitIndex: gone.splitIndex,
    });
    expect(await row(kept.id)).toMatchObject({ splitGroupId: kept.splitGroupId });
  });

  it('lets a workspace admin roll back a delete: the transfer pair comes back', async () => {
    const out = await book('ACME Store - Transfer out', '40.00');
    const into = await book('ACME Store - Transfer in', '40.00');
    const transferPairId = randomUUID();
    await rows().update(
      { id: In([out, into]) },
      { transferPairId, transferPairSource: TransferPairSource.MANUAL },
    );
    const eventId = await deleteRow(out);
    expect(await row(into)).toMatchObject({ transferPairId: null });

    await rollback(eventId, admin).expect(201);

    expect(await row(out)).toMatchObject({ transferPairId });
    expect(await row(into)).toMatchObject({ transferPairId });
  });

  it.each([
    ['member', () => member],
    ['viewer', () => viewer],
  ])('refuses a %s in plain words and leaves the row deleted', async (_role, account) => {
    const id = await book('ACME Store - Refused', '15.00');
    const eventId = await deleteRow(id);

    const refused = await rollback(eventId, account()).expect(403);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_OWNER_OR_ADMIN_ONLY');
    expect(await row(id)).toBeNull();
  });

  it("answers not found for another workspace's entry and leaves it deleted", async () => {
    const id = await book('ACME Store - Elsewhere', '25.00');
    const eventId = await deleteRow(id);

    // The outsider owns a workspace of their own and asks there.
    const missing = await request(server())
      .post(`/audit-events/${eventId}/rollback`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .set('x-workspace-id', outsider.workspaceId)
      .expect(404);

    expect(missing.body.error.code).toBe('AUDIT_EVENT_NOT_FOUND');
    expect(await row(id)).toBeNull();
  });

  it('refuses a read-only API key of the owner', async () => {
    // Creating a key is the server admin's; the key then acts as its owner.
    await dataSource.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [owner.userId]);
    const scopes = await as(request(server()).get('/api-keys/scopes')).expect(200);
    const key = await as(request(server()).post('/api-keys'))
      .send({ name: 'Reader', scopes: scopes.body.presets.read })
      .expect(201);
    await dataSource.query(`UPDATE users SET role = 'user' WHERE id = $1`, [owner.userId]);
    expect(key.body.scopes).toContain('audit_view');
    const id = await book('ACME Store - Key', '10.00');
    const eventId = await deleteRow(id);
    // The list offers it to the owner's session, not to the key that cannot press it.
    const offered = (page: request.Response) =>
      page.body.data.find((event: { id: string }) => event.id === eventId)?.canRollBack;
    expect(offered(await as(request(server()).get('/audit-events?limit=200')).expect(200))).toBe(
      true,
    );
    const listed = await request(server())
      .get('/audit-events?limit=200')
      .set('x-api-key', key.body.key)
      .expect(200);
    expect(offered(listed)).toBe(false);

    const refused = await request(server())
      .post(`/audit-events/${eventId}/rollback`)
      .set('x-api-key', key.body.key)
      .expect(403);

    // Refused for its scopes, not its owner's role: the owner may roll back.
    expect(refused.body.error.code).toBe('AUTH_API_KEY_ROUTE_FORBIDDEN');

    expect(await row(id)).toBeNull();
  });
});
