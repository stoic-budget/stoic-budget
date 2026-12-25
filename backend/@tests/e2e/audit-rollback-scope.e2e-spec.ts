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
 * Which rollbacks a workspace's owner may make (#1774): only those that check
 * what changed since and come back once (a transaction's edit or delete, how
 * the workspace looks). Statements, categories, tables and the workspace's
 * settings write an old snapshot back and stay with the server's
 * administrator; the settings blob never comes back for anyone; a failure is
 * never answered in the database's words.
 */
describe('Activity log rollback: what a workspace owner may roll back (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const email = `scope-owner-${stamp}@example.com`;
  let owner: E2eAccount;
  let categoryId: string;

  const server = () => app.getHttpServer();
  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const rollback = (eventId: string) =>
    as(request(server()).post(`/audit-events/${eventId}/rollback`));
  const workspace = async () =>
    (
      await dataSource.query('SELECT name, settings FROM workspaces WHERE id = $1', [
        owner.workspaceId,
      ])
    )[0];
  const latestWorkspaceChange = async (): Promise<string> =>
    (
      await dataSource.query(
        `SELECT id FROM audit_events WHERE workspace_id = $1 AND entity_type = 'workspace'
           AND action = 'update' ORDER BY created_at DESC LIMIT 1`,
        [owner.workspaceId],
      )
    )[0].id;
  const rename = (name: string) =>
    as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ name })
      .expect(200);
  const asServerAdmin = (on: boolean) =>
    dataSource.query('UPDATE users SET role = $2 WHERE id = $1', [
      owner.userId,
      on ? 'admin' : 'user',
    ]);

  async function bookStatement(merchant: string): Promise<string> {
    const statement = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', '12.00')
      .field('currency', 'EUR')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', '2026-07-03')
      .expect(201);
    return statement.body.id;
  }

  /** The entry "attach a file to a statement" leaves: a create of the statement, undoable. */
  async function attachEntry(statementId: string): Promise<string> {
    const [event] = await dataSource.query(
      `INSERT INTO audit_events
         (workspace_id, actor_type, actor_label, entity_type, entity_id, action, diff, is_undoable)
       VALUES ($1, 'user', 'Member One', 'statement', $2, 'create', $3, true) RETURNING id`,
      [owner.workspaceId, statementId, JSON.stringify({ before: null, after: { id: statementId } })],
    );
    return event.id;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    categoryId = (await as(request(server()).get('/categories?type=expense')).expect(200)).body[0]
      .id;
  });

  afterEach(() => asServerAdmin(false));

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  describe('outside a transaction and how the workspace looks', () => {
    it('refuses undoing "attach a file": the statement stays', async () => {
      const statementId = await bookStatement('ACME Store - Attached');
      const eventId = await attachEntry(statementId);

      const refused = await rollback(eventId).expect(400);

      expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_NOT_HERE');
      const [kept] = await dataSource.query('SELECT id FROM statements WHERE id = $1', [
        statementId,
      ]);
      expect(kept).toBeDefined();
    });

    it("refuses a category's edit, and the server admin still may", async () => {
      const category = await as(request(server()).post('/categories'))
        .send({ name: `Example Hobby ${stamp}`, type: 'expense' })
        .expect(201);
      await as(request(server()).put(`/categories/${category.body.id}`))
        .send({ name: `Example Crafts ${stamp}` })
        .expect(200);
      const [edit] = await dataSource.query(
        `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'update'
          ORDER BY created_at DESC LIMIT 1`,
        [category.body.id],
      );
      const nameNow = async () =>
        (await dataSource.query('SELECT name FROM categories WHERE id = $1', [category.body.id]))[0]
          .name;

      const refused = await rollback(edit.id).expect(400);

      expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_NOT_HERE');
      expect(await nameNow()).toBe(`Example Crafts ${stamp}`);

      await asServerAdmin(true);
      await rollback(edit.id).expect(201);
      expect(await nameNow()).toBe(`Example Hobby ${stamp}`);
    });
  });

  it("answers a server admin's failed rollback in plain words, not the database's", async () => {
    // Undoing the create deletes the statement, which its row still points at.
    const statementId = await bookStatement('ACME Store - Kept');
    const eventId = await attachEntry(statementId);
    await asServerAdmin(true);

    const refused = await rollback(eventId).expect(422);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_FAILED');
    expect(JSON.stringify(refused.body)).not.toMatch(/foreign key|violates|constraint|statements/i);
    const rows = await dataSource.getRepository(Transaction).countBy({ statementId });
    expect(rows).toBe(1);
  });

  it('never writes the settings back: a later month start stays', async () => {
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ timeZone: 'Europe/Berlin' })
      .expect(200);
    const zoneChange = await latestWorkspaceChange();
    await as(request(server()).patch(`/workspaces/${owner.workspaceId}`))
      .send({ monthStart: { kind: 'day', day: 15 } })
      .expect(200);

    const refused = await rollback(zoneChange).expect(400);
    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_NOT_HERE');

    await asServerAdmin(true);
    const refusedToAdmin = await rollback(zoneChange).expect(400);
    expect(refusedToAdmin.body.error.code).toBe('AUDIT_ROLLBACK_NOT_HERE');

    const { settings } = await workspace();
    expect(settings.monthStart).toEqual({ kind: 'day', day: 15 });
    expect(settings.timeZone).toBe('Europe/Berlin');
  });

  describe('a rename comes back once, and only over itself', () => {
    it('refuses rolling the same rename back twice: a later rename stays', async () => {
      await rename('Example Books');
      const renamed = await latestWorkspaceChange();
      await rename('Example Ledger');
      const second = await latestWorkspaceChange();
      await rollback(second).expect(201);
      expect((await workspace()).name).toBe('Example Books');
      await rename('Example Journal');

      const refused = await rollback(second).expect(400);

      expect(refused.body.error.code).toBe('AUDIT_EVENT_NOT_UNDOABLE');
      expect((await workspace()).name).toBe('Example Journal');
      // The earlier rename changed again since.
      const changed = await rollback(renamed).expect(409);
      expect(changed.body.error.code).toBe('AUDIT_ROLLBACK_CHANGED_SINCE');
      expect((await workspace()).name).toBe('Example Journal');
    });

    it('refuses rolling back a rename while another rename is being saved', async () => {
      await rename('Example Attic');
      const renamed = await latestWorkspaceChange();
      // The other rename holds the workspace row until it commits, mid-rollback.
      const runner = dataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        await runner.query('UPDATE workspaces SET name = $2 WHERE id = $1', [
          owner.workspaceId,
          'Example Loft',
        ]);
        const pending = rollback(renamed).then(response => response);
        await new Promise(resolve => setTimeout(resolve, 1500));
        await runner.commitTransaction();

        const refused = await pending;

        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_CHANGED_SINCE');
        expect((await workspace()).name).toBe('Example Loft');
      } finally {
        if (runner.isTransactionActive) await runner.rollbackTransaction();
        await runner.release();
      }
    });

    it('refuses rolling back a rename that a later one replaced, and does not offer it', async () => {
      await rename('Example Pantry');
      const first = await latestWorkspaceChange();
      await rename('Example Cellar');
      const second = await latestWorkspaceChange();
      const page = await as(request(server()).get('/audit-events?limit=200')).expect(200);
      const offered = (id: string) =>
        page.body.data.find((event: { id: string }) => event.id === id)?.canRollBack;
      expect(offered(first)).toBe(false);
      expect(offered(second)).toBe(true);

      const refused = await rollback(first).expect(409);

      expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_CHANGED_SINCE');
      expect((await workspace()).name).toBe('Example Cellar');
    });
  });
});
