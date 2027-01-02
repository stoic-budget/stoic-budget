import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { deleteUserByEmail, type E2eAccount, e2eTestingModule, registerAccount } from './helpers/e2e-app';

/**
 * Undoing a statement's trash from the activity log brings it back, as a
 * restore does, and only while the statement is still in that trash.
 */
describe('Undoing a statement trash from the activity log (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let owner: E2eAccount;
  let categoryId: string;
  let booked = 0;
  const email = `undo-statement-trash-${Date.now()}@example.com`;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const undo = (eventId: string) => as(request(server()).post(`/audit-events/${eventId}/rollback`));

  /** A manual expense: a statement with one row. */
  const book = async () => {
    const { body } = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', `${12 + booked}.50`)
      .field('currency', 'EUR')
      .field('merchant', 'ACME Market')
      .field('categoryId', categoryId)
      .field('date', `2026-07-0${++booked}`)
      .expect(201);
    return body.id as string;
  };
  const trash = async (id: string) => {
    await as(request(server()).post(`/statements/${id}/trash`)).expect(200);
    const [entry] = await dataSource.query(
      `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'delete' ORDER BY created_at DESC LIMIT 1`,
      [id],
    );
    return entry.id as string;
  };
  const restore = (id: string) => as(request(server()).post(`/statements/${id}/restore`)).expect(201);
  const stored = async (id: string) => {
    const [statement] = await dataSource.query(
      'SELECT deleted_at AS "deletedAt", balance_end AS "balanceEnd" FROM statements WHERE id = $1',
      [id],
    );
    const rows = await dataSource.query('SELECT is_duplicate FROM transactions WHERE statement_id = $1', [id]);
    return {
      deletedAt: statement.deletedAt,
      balanceEnd: statement.balanceEnd === null ? null : Number(statement.balanceEnd),
      counted: rows.map((row: { is_duplicate: boolean }) => !row.is_duplicate),
    };
  };
  /** What the activity log says about undoing one entry. */
  const offered = async (eventId: string) => {
    const page = await as(request(server()).get('/audit-events?limit=200')).expect(200);
    return page.body.data.find((event: { id: string }) => event.id === eventId)?.canRollBack;
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    // Who runs the server may undo any entry of the log, a statement's trash among them.
    await dataSource.query(`UPDATE users SET role = 'admin' WHERE email = $1`, [email]);
    categoryId = (await as(request(server()).get('/categories?type=expense')).expect(200)).body[0].id;
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('takes the statement out of the trash and counts its row again', async () => {
    const id = await book();
    const entry = await trash(id);
    expect(await offered(entry)).toBe(true);

    const undone = await undo(entry).expect(201);

    expect(undone.body).toMatchObject({ success: true });
    expect(await stored(id)).toMatchObject({ deletedAt: null, counted: [true] });
    expect(await offered(entry)).toBe(false);
  });

  it('refuses, writing nothing, once the statement is back and edited since', async () => {
    const id = await book();
    const entry = await trash(id);
    await restore(id);
    await as(request(server()).patch(`/statements/${id}`)).send({ balanceEnd: 40 }).expect(200);
    expect(await offered(entry)).toBe(false);

    const refused = await undo(entry).expect(409);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_CHANGED_SINCE');
    expect(await stored(id)).toMatchObject({ deletedAt: null, balanceEnd: 40, counted: [true] });
  });

  it('leaves a later trash to its own entry', async () => {
    const id = await book();
    const first = await trash(id);
    await restore(id);
    const second = await trash(id);
    expect(await offered(first)).toBe(false);
    expect(await offered(second)).toBe(true);

    const refused = await undo(first).expect(409);

    expect(refused.body.error.code).toBe('AUDIT_ROLLBACK_CHANGED_SINCE');
    expect(await stored(id)).toMatchObject({ deletedAt: expect.any(Date), counted: [false] });
    await undo(second).expect(201);
    expect(await stored(id)).toMatchObject({ deletedAt: null, counted: [true] });
  });
});
