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
 * The review-workflow stage lives on the statement row, so a move made through
 * POST /statements/stage is what every device and teammate sees afterwards.
 */
describe('POST /statements/stage (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let owner: E2eAccount;
  let outsider: E2eAccount;

  const emails = {
    owner: 'stage-owner@example.com',
    outsider: 'stage-outsider@example.com',
    rule: 'stage-rule@example.com',
  };

  const server = () => app.getHttpServer();

  const moveStage = (account: E2eAccount, statementIds: string[], stage: string) =>
    request(server())
      .post('/statements/stage')
      .set('Authorization', `Bearer ${account.token}`)
      .set('x-workspace-id', account.workspaceId)
      .send({ statementIds, stage });

  async function insertStatement(account: E2eAccount, name: string): Promise<string> {
    const [row] = await dataSource.query(
      `INSERT INTO statements
         (user_id, workspace_id, file_name, file_path, file_type, file_size, file_hash, bank_name, status, currency)
       VALUES ($1, $2, $3::text, '/dev/null', 'csv', 1, md5($3::text), 'other', 'completed', 'USD')
       RETURNING id`,
      [account.userId, account.workspaceId, name],
    );
    return row.id;
  }

  async function insertTransaction(
    account: E2eAccount,
    statementId: string,
    categoryId: string | null,
  ): Promise<void> {
    await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type,
          workspace_id, statement_id, category_id, currency)
       VALUES ('2026-09-01', 'Probe vendor', 'Probe purchase', 'expense', $1, $2, $3, 'USD')`,
      [account.workspaceId, statementId, categoryId],
    );
  }

  async function stageOf(statementId: string): Promise<string> {
    const [row] = await dataSource.query('SELECT stage FROM statements WHERE id = $1', [
      statementId,
    ]);
    return row.stage;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    await deleteUserByEmail(dataSource, emails.owner);
    await deleteUserByEmail(dataSource, emails.outsider);
    owner = await registerAccount(app, emails.owner, 'Stage Owner');
    outsider = await registerAccount(app, emails.outsider, 'Stage Outsider');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, emails.owner);
      await deleteUserByEmail(dataSource, emails.outsider);
      await deleteUserByEmail(dataSource, emails.rule);
    }
    await app.close();
  });

  it('starts every statement in submit', async () => {
    const id = await insertStatement(owner, 'fresh.csv');
    expect(await stageOf(id)).toBe('submit');
  });

  it('submits categorised statements and skips the one with an uncategorised transaction', async () => {
    const [category] = await dataSource.query(
      'SELECT id FROM categories WHERE workspace_id = $1 AND is_enabled = true LIMIT 1',
      [owner.workspaceId],
    );
    const ready = await insertStatement(owner, 'ready.csv');
    const blocked = await insertStatement(owner, 'blocked.csv');
    await insertTransaction(owner, ready, category.id);
    await insertTransaction(owner, blocked, category.id);
    await insertTransaction(owner, blocked, null);

    const res = await moveStage(owner, [ready, blocked], 'approve').expect(200);

    expect(res.body.updated).toEqual([ready]);
    expect(res.body.skipped).toEqual([{ id: blocked, code: 'UNCATEGORIZED_TRANSACTIONS' }]);
    expect(await stageOf(ready)).toBe('approve');
    expect(await stageOf(blocked)).toBe('submit');

    const [audit] = await dataSource.query(
      `SELECT diff FROM audit_events WHERE entity_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [ready],
    );
    expect(audit.diff).toEqual({ before: { stage: 'submit' }, after: { stage: 'approve' } });
  });

  it('asks no category of a transfer or a duplicate, as the statements list counts', async () => {
    const [category] = await dataSource.query(
      'SELECT id FROM categories WHERE workspace_id = $1 AND is_enabled = true LIMIT 1',
      [owner.workspaceId],
    );
    const id = await insertStatement(owner, 'card-with-repayment.csv');
    await insertTransaction(owner, id, category.id);
    const uncategorised = async (extra: string, value: unknown) => {
      const [row] = await dataSource.query(
        `INSERT INTO transactions
           (transaction_date, counterparty_name, payment_purpose, transaction_type,
            workspace_id, statement_id, category_id, currency, ${extra})
         VALUES ('2026-09-02', 'Card repayment', 'Repayment', 'expense', $1, $2, NULL, 'USD', $3)
         RETURNING id`,
        [owner.workspaceId, id, value],
      );
      return row.id as string;
    };
    // The repayment is linked to the checking account's leg; the copy is a duplicate.
    const repayment = await uncategorised('is_duplicate', false);
    const otherLeg = await uncategorised('is_duplicate', false);
    // Both legs of a transfer share one pair id.
    await dataSource.query('UPDATE transactions SET transfer_pair_id = $1 WHERE id = ANY($2)', [
      randomUUID(),
      [repayment, otherLeg],
    ]);
    await uncategorised('is_duplicate', true);

    const res = await moveStage(owner, [id], 'approve').expect(200);

    expect(res.body.updated).toEqual([id]);
    expect(await stageOf(id)).toBe('approve');
  });

  it('one rule for a row waiting for a category: list, stage, Review, dashboard, Confirm all', async () => {
    // A workspace of its own, so the dashboard and Review count only these rows.
    await deleteUserByEmail(dataSource, emails.rule);
    const member = await registerAccount(app, emails.rule, 'Stage Rule');
    const as = (req: request.Test) =>
      req.set('Authorization', `Bearer ${member.token}`).set('x-workspace-id', member.workspaceId);
    const [created] = await dataSource.query(
      `INSERT INTO categories (name, type, workspace_id, user_id)
       VALUES ('Uncategorized', 'expense', $1, $2)
       ON CONFLICT DO NOTHING RETURNING id`,
      [member.workspaceId, member.userId],
    );
    const fallbackId =
      created?.id ??
      (
        await dataSource.query(
          `SELECT id FROM categories WHERE workspace_id = $1 AND type = 'expense'
             AND name = 'Uncategorized' AND parent_id IS NULL`,
          [member.workspaceId],
        )
      )[0].id;
    const [switchedOff] = await dataSource.query(
      `INSERT INTO categories (name, type, user_id, workspace_id, is_enabled)
       VALUES ('Stage probe switched off', 'expense', $1, $2, false)
       RETURNING id`,
      [member.userId, member.workspaceId],
    );
    const insertRow = async (statementId: string, categoryId: string | null, pending = false) => {
      const [row] = await dataSource.query(
        `INSERT INTO transactions
           (transaction_date, counterparty_name, payment_purpose, transaction_type,
            workspace_id, statement_id, category_id, currency, is_pending)
         VALUES (CURRENT_DATE, 'ACME Store', 'Wireless Buds', 'expense', $1, $2, $3, 'USD', $4)
         RETURNING id`,
        [member.workspaceId, statementId, categoryId, pending],
      );
      return row.id as string;
    };
    const inFallback = await insertStatement(member, 'in-fallback.csv');
    const fallbackRow = await insertRow(inFallback, fallbackId);
    // A row in a category since switched off still shows that name: it has one.
    // The pending row beside it waits for the bank, not for a category.
    const inSwitchedOff = await insertStatement(member, 'in-switched-off.csv');
    await insertRow(inSwitchedOff, switchedOff.id);
    await insertRow(inSwitchedOff, null, true);

    const list = await as(request(server()).get('/statements?page=1&limit=50')).expect(200);
    const waiting = (id: string) =>
      list.body.data.find((row: { id: string }) => row.id === id)?.transactionSummary
        ?.uncategorizedCount;
    expect(waiting(inFallback)).toBe(1);
    expect(waiting(inSwitchedOff)).toBe(0);

    const filtered = await as(
      request(server()).get('/statements?page=1&limit=50&categoryId=uncategorized'),
    ).expect(200);
    expect(filtered.body.data.map((row: { id: string }) => row.id)).toEqual([inFallback]);
    // A chart's "no category" band adds up rows with no category at all: only those.
    const noCategory = await as(
      request(server()).get('/statements?page=1&limit=50&categoryId=none'),
    ).expect(200);
    expect(noCategory.body.data.map((row: { id: string }) => row.id)).toEqual([inSwitchedOff]);
    await as(request(server()).get('/receipts/documents?categoryId=none')).expect(200);

    const review = await as(
      request(server()).get('/review-inbox?kind=transaction&uncategorized=true'),
    ).expect(200);
    expect(review.body.items.map((item: { id: string }) => item.id)).toEqual([fallbackRow]);

    const dashboard = await as(request(server()).get('/dashboard')).expect(200);
    expect(dashboard.body.dataHealth.uncategorizedTransactions).toBe(1);

    const stage = await as(request(server()).post('/statements/stage'))
      .send({ statementIds: [inFallback, inSwitchedOff], stage: 'approve' })
      .expect(200);
    expect(stage.body.updated).toEqual([inSwitchedOff]);
    expect(stage.body.skipped).toEqual([{ id: inFallback, code: 'UNCATEGORIZED_TRANSACTIONS' }]);

    const confirm = (id: string) =>
      as(request(server()).post(`/review-inbox/statements/${id}/approve`)).expect(200);
    expect((await confirm(inFallback)).body).toEqual({ approved: 0, uncategorized: 1, held: 0 });
    expect((await confirm(inSwitchedOff)).body).toEqual({ approved: 1, uncategorized: 0, held: 0 });
  });

  it('walks approve → pay → approve → submit and refuses skipping a stage', async () => {
    const id = await insertStatement(owner, 'walk.csv');

    expect((await moveStage(owner, [id], 'pay').expect(200)).body.skipped).toEqual([
      { id, code: 'INVALID_STAGE_TRANSITION' },
    ]);

    await moveStage(owner, [id], 'approve').expect(200);
    await moveStage(owner, [id], 'pay').expect(200);
    expect(await stageOf(id)).toBe('pay');

    expect((await moveStage(owner, [id], 'submit').expect(200)).body.skipped).toEqual([
      { id, code: 'INVALID_STAGE_TRANSITION' },
    ]);

    await moveStage(owner, [id], 'approve').expect(200);
    await moveStage(owner, [id], 'submit').expect(200);
    expect(await stageOf(id)).toBe('submit');
  });

  it('answers a repeated request the same way without a second change', async () => {
    const id = await insertStatement(owner, 'retry.csv');

    await moveStage(owner, [id], 'approve').expect(200);
    const again = await moveStage(owner, [id], 'approve').expect(200);

    expect(again.body).toEqual({ updated: [id], skipped: [] });
    const [{ count }] = await dataSource.query(
      'SELECT COUNT(*)::int AS count FROM audit_events WHERE entity_id = $1',
      [id],
    );
    expect(count).toBe(1);
  });

  it('does not touch statements of another workspace', async () => {
    const foreign = await insertStatement(outsider, 'foreign.csv');

    const res = await moveStage(owner, [foreign], 'approve').expect(200);

    expect(res.body.skipped).toEqual([{ id: foreign, code: 'STATEMENT_NOT_FOUND' }]);
    expect(await stageOf(foreign)).toBe('submit');
  });

  it('rejects an unknown stage and a non-uuid id', async () => {
    const id = await insertStatement(owner, 'validation.csv');
    await moveStage(owner, [id], 'archived').expect(400);
    await moveStage(owner, ['not-a-uuid'], 'approve').expect(400);
    await moveStage(owner, [], 'approve').expect(400);
  });
});
