import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Transaction } from '../../src/entities/transaction.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * `GET /audit-events` says per entry whether the person asking may roll it
 * back now (#1774), by the rollback's own rules, so the page offers the button
 * exactly where pressing it works: never on an edit the rollback refuses, and
 * not hidden on one it accepts.
 */
describe('Activity log rollback: which entries it offers (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `offers-owner-${stamp}@example.com`,
    admin: `offers-admin-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let admin: E2eAccount;
  let ownerMemberId: string;
  let categoryId: string;

  const server = () => app.getHttpServer();
  const as = (req: request.Test, account = owner) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', owner.workspaceId);
  const rows = () => dataSource.getRepository(Transaction);
  const edit = (id: string, body: Record<string, unknown>) =>
    as(request(server()).put(`/transactions/${id}`)).send(body).expect(200);

  async function book(merchant: string): Promise<Transaction> {
    const statement = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', '24.00')
      .field('currency', 'EUR')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', '2026-07-03')
      .expect(201);
    return rows().findOneByOrFail({ statementId: statement.body.id });
  }

  /** The newest update entry of a row. */
  async function lastEdit(id: string): Promise<string> {
    const [event] = await dataSource.query(
      `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'update'
        ORDER BY created_at DESC LIMIT 1`,
      [id],
    );
    return event.id;
  }

  /** What `GET /audit-events` says about one entry, for one person. */
  async function offered(eventId: string, account = owner): Promise<boolean | undefined> {
    const page = await as(request(server()).get('/audit-events?limit=200'), account).expect(200);
    const entry = page.body.data.find((event: { id: string }) => event.id === eventId);
    expect(entry).toBeDefined();
    return entry.canRollBack;
  }

  const rollback = (eventId: string, account = owner) =>
    as(request(server()).post(`/audit-events/${eventId}/rollback`), account);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, emails.owner, 'Member One');
    admin = await registerAccount(app, emails.admin, 'Member Two');
    const invite = await as(request(server()).post(`/workspaces/${owner.workspaceId}/invitations`))
      .send({ email: admin.email, role: 'admin', permissions: { canEditStatements: true } })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    [{ id: ownerMemberId }] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, owner.userId],
    );
    categoryId = (await as(request(server()).get('/categories?type=expense')).expect(200)).body[0]
      .id;
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it.each([
    ['an amount edit', 'ACME Store - Amount', { amount: 42 }],
    [
      'a rename of the counterparty, which re-matches the payee',
      'ACME Store - Renamed',
      { counterpartyName: 'Example Market' },
    ],
  ])('offers no rollback of %s, which the rollback refuses', async (_label, merchant, body) => {
    const row = await book(merchant);
    await edit(row.id, body);
    const eventId = await lastEdit(row.id);

    expect(await offered(eventId)).toBe(false);
    await rollback(eventId).expect(409);
  });

  it('offers the rollback of a comment edit, and it works', async () => {
    const row = await book('ACME Store - Comment');
    await edit(row.id, { comments: 'Gift for Member Two' });
    const eventId = await lastEdit(row.id);

    expect(await offered(eventId)).toBe(true);
    expect(await offered(eventId, admin)).toBe(true);
    await rollback(eventId).expect(201);
    expect((await rows().findOneByOrFail({ id: row.id })).comments).toBeNull();
    // Spent now.
    expect(await offered(eventId)).toBe(false);
  });

  it("offers an admin no rollback of a bulk note on the owner's private row", async () => {
    const row = await book('ACME Store - Private note');
    await edit(row.id, { ownerMemberId });
    await edit(row.id, { isPrivate: true });
    await as(request(server()).post('/transactions/bulk-annotate'))
      .send({ ids: [row.id], note: 'Example note' })
      .expect(200);
    const eventId = await lastEdit(row.id);

    expect(await offered(eventId, admin)).toBe(false);
    await rollback(eventId, admin).expect(404);
    expect(await offered(eventId)).toBe(true);
  });

  it('offers an admin no rollback of an edit to a row that is private now', async () => {
    const row = await book('ACME Store - Private now');
    await edit(row.id, { ownerMemberId });
    await edit(row.id, { comments: 'Shared then' });
    const eventId = await lastEdit(row.id);
    await edit(row.id, { isPrivate: true });

    expect(await offered(eventId, admin)).toBe(false);
    await rollback(eventId, admin).expect(404);
  });

  it('offers an admin the rollback of an edit made while private, once the row is shared', async () => {
    const row = await book('ACME Store - Shared now');
    await edit(row.id, { ownerMemberId });
    await edit(row.id, { isPrivate: true });
    await edit(row.id, { comments: 'Private then' });
    const eventId = await lastEdit(row.id);
    await edit(row.id, { isPrivate: false });

    expect(await offered(eventId, admin)).toBe(true);
    await rollback(eventId, admin).expect(201);
  });

  it('offers a deleted row until it is back', async () => {
    const row = await book('ACME Store - Deleted');
    await as(request(server()).delete(`/transactions/${row.id}`)).expect(204);
    const [{ id: eventId }] = await dataSource.query(
      `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'delete'`,
      [row.id],
    );

    expect(await offered(eventId)).toBe(true);
    await rollback(eventId).expect(201);
    expect(await offered(eventId)).toBe(false);
  });
});
