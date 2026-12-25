import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { TaxReturn, TaxReturnStatus } from '../../src/entities/tax-return.entity';
import { Transaction } from '../../src/entities/transaction.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * What a rollback from the activity log may write, now that workspace owners
 * and admins can press it (#1774): a change to the workspace itself only by its
 * owner and only the fields it changed (never who owns it, never the VAT
 * status); another member's private row stays theirs; a delete comes back
 * once; never into a filed tax period, never pointing at a category that is
 * gone, and never with the database's own words for an answer.
 */
describe('Activity log rollback: what it may write (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `restore-owner-${stamp}@example.com`,
    admin: `restore-admin-${stamp}@example.com`,
    former: `restore-former-${stamp}@example.com`,
    heir: `restore-heir-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let admin: E2eAccount;
  let former: E2eAccount;
  let heir: E2eAccount;
  let ownerMemberId: string;
  let categoryId: string;

  const server = () => app.getHttpServer();
  const as = (req: request.Test, account = owner, workspaceId = owner.workspaceId) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', workspaceId);
  const rows = () => dataSource.getRepository(Transaction);
  const row = (id: string) => rows().findOneBy({ id });
  const rollback = (eventId: string, account = owner, workspaceId = owner.workspaceId) =>
    as(request(server()).post(`/audit-events/${eventId}/rollback`), account, workspaceId);

  async function book(merchant: string, amount: string, date = '2026-07-03'): Promise<string> {
    const statement = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', amount)
      .field('currency', 'EUR')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', date)
      .expect(201);
    return (await rows().findOneByOrFail({ statementId: statement.body.id })).id;
  }

  async function deleteRow(id: string): Promise<string> {
    await as(request(server()).delete(`/transactions/${id}`)).expect(204);
    return latest(`entity_id = '${id}' AND action = 'delete'`);
  }

  /** The newest audit entry matching `where` (built from ids the test made). */
  async function latest(where: string): Promise<string> {
    const [event] = await dataSource.query(
      `SELECT id FROM audit_events WHERE ${where} ORDER BY created_at DESC LIMIT 1`,
    );
    return event.id;
  }

  async function join(host: E2eAccount, account: E2eAccount, role: string): Promise<void> {
    const invite = await as(
      request(server()).post(`/workspaces/${host.workspaceId}/invitations`),
      host,
      host.workspaceId,
    )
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
    former = await registerAccount(app, emails.former, 'Member Three');
    heir = await registerAccount(app, emails.heir, 'Member Four');
    await join(owner, admin, 'admin');
    [{ id: ownerMemberId }] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, owner.userId],
    );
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

  describe('a change to the workspace itself', () => {
    it('stays with the owner: a former owner cannot take the workspace back by undoing a rename', async () => {
      const ws = former.workspaceId;
      await join(former, heir, 'admin');
      await as(request(server()).patch(`/workspaces/${ws}`), former, ws)
        .send({ name: 'Example Books' })
        .expect(200);
      const renamed = await latest(
        `workspace_id = '${ws}' AND entity_type = 'workspace' AND action = 'update'`,
      );
      await as(request(server()).patch(`/workspaces/${ws}/members/${heir.userId}/role`), former, ws)
        .send({ role: 'owner' })
        .expect(200);
      const offeredTo = async (account: E2eAccount) =>
        (
          await as(request(server()).get('/audit-events?limit=200'), account, ws).expect(200)
        ).body.data.find((event: { id: string }) => event.id === renamed)?.canRollBack;
      // Offered to the owner, not to the admin.
      expect(await offeredTo(former)).toBe(false);
      expect(await offeredTo(heir)).toBe(true);

      const refused = await rollback(renamed, former, ws).expect(403);

      expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_WORKSPACE_OWNER_ONLY');
      const [kept] = await dataSource.query('SELECT owner_id, name FROM workspaces WHERE id = $1', [
        ws,
      ]);
      expect(kept).toEqual({ owner_id: heir.userId, name: 'Example Books' });

      // The new owner may undo the rename: the name comes back, the owner stays.
      await rollback(renamed, heir, ws).expect(201);
      const [after] = await dataSource.query('SELECT owner_id, name FROM workspaces WHERE id = $1', [
        ws,
      ]);
      expect(after.owner_id).toBe(heir.userId);
      expect(after.name).not.toBe('Example Books');
      await as(request(server()).delete(`/workspaces/${ws}`), former, ws).expect(403);
    });

    it('is refused for an admin, even of a plain rename', async () => {
      await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
        .send({ name: 'Example Household' })
        .expect(200);
      const renamed = await latest(
        `workspace_id = '${owner.workspaceId}' AND entity_type = 'workspace' AND action = 'update'`,
      );

      const refused = await rollback(renamed, admin).expect(403);

      expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_WORKSPACE_OWNER_ONLY');
    });

    it('never puts a VAT status back: Tax settings does, with its re-assessment', async () => {
      const [{ vat_status: was }] = await dataSource.query(
        'SELECT vat_status FROM workspaces WHERE id = $1',
        [owner.workspaceId],
      );
      const next = was === 'registered' ? 'not_registered' : 'registered';
      await as(request(server()).put('/tax/settings/vat-status')).send({ status: next }).expect(200);
      const changed = await latest(
        `workspace_id = '${owner.workspaceId}' AND entity_type = 'workspace' AND action = 'update'`,
      );

      const [entry] = await dataSource.query('SELECT is_undoable FROM audit_events WHERE id = $1', [
        changed,
      ]);
      expect(entry.is_undoable).toBe(false);

      const refused = await rollback(changed).expect(400);

      expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_VAT_STATUS');
      const [now] = await dataSource.query('SELECT vat_status FROM workspaces WHERE id = $1', [
        owner.workspaceId,
      ]);
      expect(now.vat_status).toBe(next);
    });

    it.each(['create', 'delete'])(
      'refuses a %s filed under the workspace and leaves the workspace as it is',
      async action => {
        // As older entries were written (a balance account added or removed): undoable, about the workspace.
        const [event] = await dataSource.query(
          `INSERT INTO audit_events
             (workspace_id, actor_type, actor_label, entity_type, entity_id, action, diff, is_undoable)
           VALUES ($1, 'user', 'Member One', 'workspace', $1, $2, $3, true) RETURNING id`,
          [
            owner.workspaceId,
            action,
            JSON.stringify(
              action === 'create'
                ? { before: null, after: { name: 'Example Savings' } }
                : { before: { name: 'Example Savings' }, after: null },
            ),
          ],
        );

        const refused = await rollback(event.id).expect(400);

        expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_NOT_HERE');
        const [kept] = await dataSource.query('SELECT name FROM workspaces WHERE id = $1', [
          owner.workspaceId,
        ]);
        expect(kept.name).toBe('Example Household');
      },
    );
  });

  it("does not bring back another member's deleted private row", async () => {
    const id = await book('Example Jeweller - Ring', '77.00');
    await as(request(server()).put(`/transactions/${id}`)).send({ ownerMemberId }).expect(200);
    await as(request(server()).put(`/transactions/${id}`))
      .send({ isPrivate: true, comments: 'Gift' })
      .expect(200);
    const eventId = await deleteRow(id);

    await rollback(eventId, admin).expect(404);
    expect(await row(id)).toBeNull();

    // Its owner can.
    await rollback(eventId).expect(201);
    expect(await row(id)).toMatchObject({ isPrivate: true, ownerMemberId });
  });

  describe('a delete comes back once', () => {
    it('refuses a second rollback and keeps the edits made since', async () => {
      const id = await book('ACME Store - Twice', '42.00');
      const eventId = await deleteRow(id);
      await rollback(eventId).expect(201);
      await rows().update({ id }, { amount: 99, debit: 99 });

      const refused = await rollback(eventId).expect(409);

      expect(refused.body.error.code).toBe('TRANSACTION_ALREADY_BACK');
      expect(Number((await rows().findOneByOrFail({ id })).amount)).toBe(99);
      const [entry] = await dataSource.query('SELECT is_undoable FROM audit_events WHERE id = $1', [
        eventId,
      ]);
      expect(entry.is_undoable).toBe(false);
    });

    it('refuses an entry undone before its row was deleted again, even one left undoable', async () => {
      const id = await book('ACME Store - Again', '42.00');
      const first = await deleteRow(id);
      await rollback(first).expect(201);
      // As entries undone before #1774 were left: still marked undoable.
      await dataSource.query('UPDATE audit_events SET is_undoable = true WHERE id = $1', [first]);
      await rows().update({ id }, { amount: 99, debit: 99 });
      const second = await deleteRow(id);

      const refused = await rollback(first).expect(409);

      expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_CHANGED_SINCE');
      expect(await row(id)).toBeNull();
      // The newest delete is the one that rolls back, with the later amount.
      await rollback(second).expect(201);
      expect(Number((await rows().findOneByOrFail({ id })).amount)).toBe(99);
    });

    it('lets one of two rollbacks at once through', async () => {
      const id = await book('ACME Store - At once', '15.00');
      const eventId = await deleteRow(id);

      const both = await Promise.all([rollback(eventId), rollback(eventId)]);

      expect(both.map(res => res.status).sort()).toEqual([201, 409]);
      const [{ n }] = await dataSource.query(
        `SELECT count(*)::int AS n FROM audit_events WHERE meta ->> 'rollbackOf' = $1`,
        [eventId],
      );
      expect(n).toBe(1);
    });
  });

  it('keeps a row dated in a filed tax period deleted', async () => {
    const id = await book('ACME Store - Filed', '19.00', '2026-04-14');
    const eventId = await deleteRow(id);
    const [jurisdiction] = await dataSource.query('SELECT id FROM tax_jurisdictions LIMIT 1');
    await dataSource.getRepository(TaxReturn).save({
      workspaceId: owner.workspaceId,
      jurisdictionId: jurisdiction.id,
      periodStart: '2026-04-01',
      periodEnd: '2026-06-30',
      status: TaxReturnStatus.FILED,
      outputTax: 0,
      inputTax: 0,
      netPayable: 0,
      currency: 'EUR',
      filedAt: new Date(),
      snapshot: [],
    });

    const refused = await rollback(eventId).expect(409);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_PERIOD_FILED');
    expect(await row(id)).toBeNull();
  });

  it('names a category deleted since instead of the database error', async () => {
    const category = await as(request(server()).post('/categories'))
      .send({ name: `Example Hobby ${stamp}`, type: 'expense' })
      .expect(201);
    const id = await book('ACME Store - Hobby', '16.00');
    await rows().update({ id }, { categoryId: category.body.id });
    const eventId = await deleteRow(id);
    await as(request(server()).delete(`/categories/${category.body.id}`)).expect(200);

    const refused = await rollback(eventId).expect(409);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_CATEGORY_GONE');
    expect(JSON.stringify(refused.body)).not.toMatch(/foreign key|violates|constraint/i);
    expect(await row(id)).toBeNull();
  });

  it('answers a failure it cannot name in plain words, not the database error', async () => {
    const id = await book('ACME Store - Broken', '17.00');
    const eventId = await deleteRow(id);
    // A snapshot holding an amount Postgres refuses: the insert fails.
    await dataSource.query(
      `UPDATE audit_events SET diff = jsonb_set(diff, '{before,amount}', to_jsonb($2::text))
        WHERE id = $1`,
      [eventId, 'not-a-number'],
    );

    const refused = await rollback(eventId).expect(422);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_FAILED');
    expect(JSON.stringify(refused.body)).not.toMatch(/foreign key|violates|constraint|invalid input|numeric/i);
    expect(await row(id)).toBeNull();
  });
});
