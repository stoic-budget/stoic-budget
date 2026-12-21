import { randomUUID } from 'node:crypto';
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
 * "Choose columns": the import wizard takes the place of a CSV statement that
 * could not be read. One document is left, and nothing is lost on the way.
 */
describe('Import in place of an unreadable statement (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `replace-owner-${stamp}@example.com`,
    member: `replace-member-${stamp}@example.com`,
    other: `replace-other-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let member: E2eAccount;
  let other: E2eAccount;

  const headers = ['When', 'Who', 'Sum'];
  const mapping = { date: 0, merchant: 1, amount: 2 };
  const COFFEE = ['2026-03-02', 'Corner Cafe', '-4.50'];
  const BUDS = ['2026-03-03', 'ACME Store - Wireless Buds', '-19.99'];

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const runImport = (
    rows: string[][],
    replacesStatementId?: string,
    { dryRun = false, account = owner } = {},
  ) =>
    as(account, request(server()).post('/entity-imports')).send({
      target: 'transactions',
      mapping,
      rows,
      headers,
      fileName: 'export.csv',
      dryRun,
      options: { currency: 'USD', categorize: false, replacesStatementId },
    });

  /** A statement as a reading that lost rows leaves it: the rows it did read, held for review. */
  const unreadStatement = async (rows: string[][], fileType = 'csv', status = 'needs_review') => {
    const id = rows.length
      ? (await runImport(rows).expect(201)).body.createdIds[0]
      : randomUUID();
    if (!rows.length) {
      await dataSource.query(
        `INSERT INTO statements (id, user_id, workspace_id, file_name, file_path, file_type, file_size, file_hash, bank_name, status, currency)
         VALUES ($1, $2, $3, 'broken.csv', '/tmp/none', 'csv', 1, $4, 'other', 'error', 'USD')`,
        [id, owner.userId, owner.workspaceId, id],
      );
    }
    await dataSource.query('UPDATE statements SET status = $2, file_type = $3 WHERE id = $1', [
      id,
      status,
      fileType,
    ]);
    return id as string;
  };

  const live = async () =>
    dataSource.query(
      `SELECT s.id, count(t.id)::int AS rows FROM statements s
         LEFT JOIN transactions t ON t.statement_id = s.id
        WHERE s.workspace_id = $1 AND s.deleted_at IS NULL
        GROUP BY s.id`,
      [owner.workspaceId],
    );

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, emails.owner, 'Member One');
    member = await registerAccount(app, emails.member, 'Member Two');
    other = await registerAccount(app, emails.other, 'Member Three');
    const invite = await as(
      owner,
      request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
    )
      .send({ email: member.email, role: 'member' })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
  });

  beforeEach(async () => {
    await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [owner.workspaceId]);
    await dataSource.query('DELETE FROM statements WHERE workspace_id = $1', [owner.workspaceId]);
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) {
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app.close();
  });

  it('leaves one statement with every row, the already-read one included, and undoes it', async () => {
    const old = await unreadStatement([COFFEE]);

    const preview = await runImport([COFFEE, BUDS], old, { dryRun: true }).expect(201);
    expect(preview.body.counts).toMatchObject({ created: 2, skipped: 0 });
    expect(await live()).toEqual([{ id: old, rows: 1 }]);

    const res = await runImport([COFFEE, BUDS], old).expect(201);
    expect(res.body.counts).toMatchObject({ created: 2, skipped: 0 });
    expect(await live()).toEqual([{ id: res.body.createdIds[0], rows: 2 }]);

    await as(owner, request(server()).delete(`/entity-imports/${res.body.batchId}`)).expect(200);
    expect(await live()).toEqual([{ id: old, rows: 1 }]);
  });

  it('keeps the old statement when the import creates nothing', async () => {
    const old = await unreadStatement([]);

    await runImport([['not a date', 'Corner Cafe', 'x']], old).expect(400);
    expect(await live()).toEqual([{ id: old, rows: 0 }]);
  });

  it('refuses a statement that read fine, a PDF, and one of another workspace', async () => {
    const done = await unreadStatement([COFFEE], 'csv', 'completed');
    await runImport([BUDS], done).expect(404);
    const pdf = await unreadStatement([], 'pdf', 'error');
    await runImport([BUDS], pdf).expect(404);
    const csv = await unreadStatement([]);
    await as(other, request(server()).post('/entity-imports'))
      .set('x-workspace-id', other.workspaceId)
      .send({
        target: 'transactions',
        mapping,
        rows: [BUDS],
        options: { currency: 'USD', replacesStatementId: csv },
      })
      .expect(404);
    expect((await live()).map((row: { id: string }) => row.id).sort()).toEqual(
      [done, pdf, csv].sort(),
    );
  });

  it('does not let a member replace a document somebody else uploaded', async () => {
    const old = await unreadStatement([]);

    await runImport([BUDS], old, { account: member }).expect(403);
    expect(await live()).toEqual([{ id: old, rows: 0 }]);
  });
});
