import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { deleteUserByEmail, type E2eAccount, e2eTestingModule, registerAccount } from './helpers/e2e-app';

/** Undoing a statement's trash from the activity log brings it back, as a restore does. */
describe('Undoing a statement trash from the activity log (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let owner: E2eAccount;
  const email = `undo-statement-trash-${Date.now()}@example.com`;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    // Who runs the server may undo any entry of the log, a statement's trash among them.
    await dataSource.query(`UPDATE users SET role = 'admin' WHERE email = $1`, [email]);
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('takes the statement out of the trash and counts its row again', async () => {
    const categoryId = (await as(request(server()).get('/categories?type=expense')).expect(200)).body[0].id;
    const created = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', '12.50')
      .field('currency', 'EUR')
      .field('merchant', 'ACME Market')
      .field('categoryId', categoryId)
      .field('date', '2026-07-01')
      .expect(201);
    const statementId: string = created.body.id;
    await as(request(server()).post(`/statements/${statementId}/trash`)).expect(200);
    const [trashed] = await dataSource.query(
      `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'delete' ORDER BY created_at DESC LIMIT 1`,
      [statementId],
    );

    const undone = await as(request(server()).post(`/audit-events/${trashed.id}/rollback`)).expect(201);

    expect(undone.body).toMatchObject({ success: true });
    const [statement] = await dataSource.query('SELECT deleted_at FROM statements WHERE id = $1', [statementId]);
    expect(statement.deleted_at).toBeNull();
    const rows = await dataSource.query('SELECT is_duplicate FROM transactions WHERE statement_id = $1', [
      statementId,
    ]);
    expect(rows).toEqual([{ is_duplicate: false }]);
  });

  it('refuses, writing nothing, once the statement is back already', async () => {
    const categoryId = (await as(request(server()).get('/categories?type=expense')).expect(200)).body[0].id;
    const created = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', '7.25')
      .field('currency', 'EUR')
      .field('merchant', 'ACME Cafe')
      .field('categoryId', categoryId)
      .field('date', '2026-07-02')
      .expect(201);
    const statementId: string = created.body.id;
    await as(request(server()).post(`/statements/${statementId}/trash`)).expect(200);
    await as(request(server()).post(`/statements/${statementId}/restore`)).expect(201);
    const [trashed] = await dataSource.query(
      `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'delete' ORDER BY created_at DESC LIMIT 1`,
      [statementId],
    );

    const refused = await as(request(server()).post(`/audit-events/${trashed.id}/rollback`)).expect(409);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_CHANGED_SINCE');
    const rows = await dataSource.query('SELECT is_duplicate FROM transactions WHERE statement_id = $1', [
      statementId,
    ]);
    expect(rows).toEqual([{ is_duplicate: false }]);
  });
});
