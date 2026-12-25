import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { TRAIL_BUDGET } from '../../src/modules/audit/rollback/rollback-offers';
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
    leaver: `offers-leaver-${stamp}@example.com`,
    past: `offers-past-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let admin: E2eAccount;
  let leaver: E2eAccount;
  let ownerMemberId: string;
  let categoryId: string;

  const server = () => app.getHttpServer();
  const as = (req: request.Test, account = owner) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', owner.workspaceId);
  const rows = () => dataSource.getRepository(Transaction);
  const edit = (id: string, body: Record<string, unknown>) =>
    as(request(server()).put(`/transactions/${id}`)).send(body).expect(200);

  async function book(merchant: string, account = owner, category = categoryId): Promise<Transaction> {
    const statement = await request(server())
      .post('/statements/manual-expense')
      .set('Authorization', `Bearer ${account.token}`)
      .set('x-workspace-id', account.workspaceId)
      .field('amount', '24.00')
      .field('currency', 'EUR')
      .field('merchant', merchant)
      .field('categoryId', category)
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

  async function deleteRow(id: string): Promise<string> {
    await as(request(server()).delete(`/transactions/${id}`)).expect(204);
    const [event] = await dataSource.query(
      `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'delete'
        ORDER BY created_at DESC LIMIT 1`,
      [id],
    );
    return event.id;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, emails.owner, 'Member One');
    admin = await registerAccount(app, emails.admin, 'Member Two');
    leaver = await registerAccount(app, emails.leaver, 'Member Three');
    for (const [account, role] of [
      [admin, 'admin'],
      [leaver, 'member'],
    ] as const) {
      const invite = await as(
        request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
      )
        .send({ email: account.email, role, permissions: { canEditStatements: true } })
        .expect(201);
      await request(server())
        .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
        .set('Authorization', `Bearer ${account.token}`)
        .expect(200);
    }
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
    const refused = await rollback(eventId).expect(409);
    expect(refused.body.error.code).toBe('TRANSACTION_CHANGE_NOT_UNDOABLE');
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

  it('offers a delete undone before, and deleted again since, no more: the later delete instead', async () => {
    const row = await book('ACME Store - Deleted twice');
    const first = await deleteRow(row.id);
    await rollback(first).expect(201);
    // Undone before entries were spent on undo: still marked undoable.
    await dataSource.query('UPDATE audit_events SET is_undoable = true WHERE id = $1', [first]);
    const second = await deleteRow(row.id);

    expect(await offered(first)).toBe(false);
    expect(await offered(second)).toBe(true);
    const refused = await rollback(first).expect(409);
    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_CHANGED_SINCE');
  });

  it('offers no rollback of a delete whose row is back, even when nothing says it was undone', async () => {
    const row = await book('ACME Store - Back');
    const eventId = await deleteRow(row.id);
    await rollback(eventId).expect(201);
    // An entry still marked undoable, and no rollback in the trail naming it.
    await dataSource.query('UPDATE audit_events SET is_undoable = true WHERE id = $1', [eventId]);
    await dataSource.query(
      `UPDATE audit_events SET meta = meta - 'rollbackOf' WHERE meta ->> 'rollbackOf' = $1`,
      [eventId],
    );

    expect(await offered(eventId)).toBe(false);
    const refused = await rollback(eventId).expect(409);
    expect(refused.body.error.code).toBe('TRANSACTION_ALREADY_BACK');
  });

  it("offers an admin no rollback of the owner's unhide, which would make the row private again", async () => {
    const row = await book('ACME Store - Unhidden');
    await edit(row.id, { ownerMemberId });
    await edit(row.id, { isPrivate: true });
    await edit(row.id, { isPrivate: false });
    const eventId = await lastEdit(row.id);

    expect(await offered(eventId, admin)).toBe(false);
    expect(await offered(eventId)).toBe(true);
    const refused = await rollback(eventId, admin).expect(403);
    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_PRIVATE_NOT_YOURS');
    expect((await rows().findOneByOrFail({ id: row.id })).isPrivate).toBe(false);
  });

  it('offers no rollback of a reassignment away from a member who has left, and says why', async () => {
    const row = await book('ACME Store - Reassigned');
    const [{ id: leaverMemberId }] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, leaver.userId],
    );
    await edit(row.id, { ownerMemberId: leaverMemberId });
    await edit(row.id, { ownerMemberId });
    const eventId = await lastEdit(row.id);
    expect(await offered(eventId)).toBe(true);
    await as(
      request(server()).delete(`/workspaces/${owner.workspaceId}/members/${leaver.userId}`),
    ).expect(200);

    expect(await offered(eventId)).toBe(false);
    const refused = await rollback(eventId).expect(409);
    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_EARLIER_OWNER_LEFT');
    expect((await rows().findOneByOrFail({ id: row.id })).ownerMemberId).toBe(ownerMemberId);
  });

  it('offers nothing inside a past version, which only shows', async () => {
    const past = await registerAccount(app, emails.past, 'Member Four');
    const asPast = (req: request.Test) =>
      req.set('Authorization', `Bearer ${past.token}`).set('x-workspace-id', past.workspaceId);
    const [category] = (await asPast(request(server()).get('/categories?type=expense')).expect(200))
      .body;
    const row = await book('ACME Store - Then', past, category.id);
    await request(server())
      .put(`/transactions/${row.id}`)
      .set('Authorization', `Bearer ${past.token}`)
      .set('x-workspace-id', past.workspaceId)
      .send({ comments: 'Example note' })
      .expect(200);
    const eventId = await lastEdit(row.id);
    await dataSource.query(`UPDATE workspaces SET kind = 'version' WHERE id = $1`, [
      past.workspaceId,
    ]);

    const page = await asPast(request(server()).get('/audit-events?limit=200')).expect(200);
    expect(page.body.data.find((event: { id: string }) => event.id === eventId).canRollBack).toBe(
      false,
    );
    const refused = await asPast(request(server()).post(`/audit-events/${eventId}/rollback`)).expect(
      403,
    );
    expect(refused.body.error.code).toBe('VERSION_READ_ONLY');
  });

  it('keeps the list quick on a row with a long history, and the flag right', async () => {
    const row = await book('ACME Store - Long history');
    await edit(row.id, { comments: 'Note 0' });
    const first = await lastEdit(row.id);
    // 10,000 more comment edits of the one row, shaped as the app writes them.
    const count = 10_000;
    await dataSource.query(
      `INSERT INTO audit_events (workspace_id, actor_type, actor_id, actor_label, entity_type,
              entity_id, action, diff, meta, is_undoable, severity, created_at)
       SELECT e.workspace_id, e.actor_type, e.actor_id, e.actor_label, e.entity_type, e.entity_id,
              e.action,
              jsonb_set(jsonb_set(e.diff, '{before,comments}', to_jsonb('Note ' || (g - 1))),
                        '{after,comments}', to_jsonb('Note ' || g)),
              e.meta, true, e.severity, e.created_at + g * interval '1 millisecond'
         FROM audit_events e, generate_series(1, $2::int) g WHERE e.id = $1`,
      [first, count],
    );
    await rows().update({ id: row.id }, { comments: `Note ${count}` });
    const timed = async (path: string) => {
      const started = Date.now();
      const page = await as(request(server()).get(path)).expect(200);
      return { page, ms: Date.now() - started };
    };

    const newest = await timed('/audit-events?limit=200');
    // A page deep in the history: the trail from there onwards is read.
    const deep = await timed('/audit-events?limit=200&page=40');

    const flags = newest.page.body.data
      .filter((event: { entityId: string }) => event.entityId === row.id)
      .map((event: { canRollBack: boolean }) => event.canRollBack);
    expect(flags[0]).toBe(true);
    expect(flags.slice(1)).not.toContain(true);
    expect(deep.page.body.data.length).toBe(200);
    expect(
      deep.page.body.data.some((event: { canRollBack: boolean }) => event.canRollBack),
    ).toBe(false);
    // Generous bounds for a loaded machine: before the trail was bounded these
    // took 19 s and 11 s; now about 0.4 s and 1.5 s.
    expect(newest.ms).toBeLessThan(5000);
    expect(deep.ms).toBeLessThan(5000);
  });

  it('reads a bounded number of trail entries for a deep page of many rows', async () => {
    const source = await book('ACME Store - Many rows');
    await edit(source.id, { comments: 'Note 0' });
    const template = await lastEdit(source.id);
    const rowCount = 100;
    const later = 60;
    // Copies of the row, each with the template's edit and then 60 later comment
    // edits: the shape one bulk note a page leaves behind.
    const copies = (
      (await dataSource.query(
        `INSERT INTO transactions SELECT (jsonb_populate_record(NULL::transactions,
           to_jsonb(t) || jsonb_build_object('id', gen_random_uuid(), 'fingerprint', null))).*
         FROM transactions t, generate_series(1, $2::int) WHERE t.id = $1 RETURNING id`,
        [source.id, rowCount],
      )) as Array<{ id: string }>
    ).map(copy => copy.id);
    await dataSource.query(
      `INSERT INTO audit_events (workspace_id, actor_type, actor_id, actor_label, entity_type,
              entity_id, action, diff, meta, is_undoable, severity, created_at)
       SELECT e.workspace_id, e.actor_type, e.actor_id, e.actor_label, e.entity_type, r.id, e.action,
              jsonb_set(jsonb_set(e.diff, '{before,comments}',
                CASE WHEN g = 0 THEN 'null'::jsonb ELSE to_jsonb('Note ' || (g - 1)) END),
                '{after,comments}', to_jsonb('Note ' || g)),
              e.meta, true, e.severity,
              now() + interval '1 day' + (g * 200 + r.n) * interval '1 millisecond'
         FROM audit_events e, unnest($2::uuid[]) WITH ORDINALITY AS r(id, n),
              generate_series(0, $3::int) g
        WHERE e.id = $1`,
      [template, copies, later],
    );
    await dataSource.query('UPDATE transactions SET comments = $2 WHERE id = ANY($1::uuid[])', [
      copies,
      `Note ${later}`,
    ]);
    // Every trail entry the list reads, counted at the database.
    const query = vi.spyOn(dataSource.manager, 'query');
    const trailRowsRead = async () => {
      let total = 0;
      for (const [index, [sql]] of query.mock.calls.entries()) {
        if (String(sql).includes('CROSS JOIN LATERAL')) {
          total += ((await query.mock.results[index]?.value) as unknown[]).length;
        }
      }
      query.mockClear();
      return total;
    };

    try {
      // The copies' first edits, under all their later ones.
      const deep = await as(
        request(server()).get(`/audit-events?limit=${rowCount}&page=${later + 1}`),
      ).expect(200);
      const deepRead = await trailRowsRead();
      const newest = await as(request(server()).get(`/audit-events?limit=${rowCount}`)).expect(
        200,
      );
      const newestRead = await trailRowsRead();

      const deepIds = deep.body.data.map((event: { entityId: string }) => event.entityId);
      expect(new Set(deepIds)).toEqual(new Set(copies));
      expect(deep.body.data.some((event: { canRollBack: boolean }) => event.canRollBack)).toBe(
        false,
      );
      // Without the bound: 100 rows x 61 entries.
      expect(deepRead).toBeGreaterThan(0);
      expect(deepRead).toBeLessThanOrEqual(TRAIL_BUDGET);
      // Each row's newest edit is still offered.
      expect(newest.body.data.map((event: { canRollBack: boolean }) => event.canRollBack)).toEqual(
        copies.map(() => true),
      );
      expect(newestRead).toBeLessThanOrEqual(TRAIL_BUDGET);
    } finally {
      query.mockRestore();
    }
  });
});
