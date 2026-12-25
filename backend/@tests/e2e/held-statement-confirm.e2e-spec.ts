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
 * A statement held for a check (`needs_review`) promises on its page that its
 * rows stay out until someone confirms the discrepancy (#1770). Its rows stay
 * out because nothing counts a row still waiting in Review, so no path may
 * confirm one before "Confirm discrepancy": Review answers how many it left,
 * an edit is refused with the reason, a bulk edit skips the row. A row
 * confirmed before this rule counts as any confirmed row does.
 */
describe('Confirming rows of a statement held for a check (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `held-confirm-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let categoryId: string;
  let currency: string;
  const year = 2024;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Member One');
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    categoryId = categories.body[0].id;
    [{ currency }] = await dataSource.query('SELECT currency FROM workspaces WHERE id = $1', [
      owner.workspaceId,
    ]);
  });

  afterAll(async () => {
    if (dataSource) {
      await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [
        owner.workspaceId,
      ]);
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  /** A held statement with one categorised spending row, in a month of its own. */
  async function heldRow(
    month: number,
    amount: number,
    { verified = false, walletId = null as string | null, category = categoryId as string | null } = {},
  ) {
    const [statement] = await dataSource.query(
      `INSERT INTO statements
         (user_id, workspace_id, file_name, file_path, file_type, file_size, file_hash, bank_name, status, currency, wallet_id)
       VALUES ($1, $2, 'bank.xlsx', '/dev/null', 'xlsx', 1, md5(random()::text), 'other', 'needs_review', $3, $4)
       RETURNING id`,
      [owner.userId, owner.workspaceId, currency, walletId],
    );
    const [row] = await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          statement_id, wallet_id, amount, debit, currency, is_verified, category_id, category_source)
       VALUES ($1, 'ACME Store', 'ACME Store', 'expense', $2, $3, $4, $5, $5, $6, $7, $8, 'rule')
       RETURNING id`,
      [
        `${year}-${String(month).padStart(2, '0')}-14`,
        owner.workspaceId,
        statement.id,
        walletId,
        amount,
        currency,
        verified,
        category,
      ],
    );
    return { statementId: statement.id as string, rowId: row.id as string };
  }

  const expenseIn = async (month: number): Promise<number> =>
    (await as(request(server()).get(`/reports/monthly?year=${year}&month=${month}`)).expect(200))
      .body.comparison.currentPeriod.expense;
  const stored = async (rowId: string): Promise<{ is_verified: boolean; category_id: string }> =>
    (
      await dataSource.query('SELECT is_verified, category_id FROM transactions WHERE id = $1', [
        rowId,
      ])
    )[0];
  const approve = (body: { ids: string[]; categoryId?: string }) =>
    as(request(server()).post('/review-inbox/transactions/approve')).send(body).expect(200);

  it('Review leaves the row waiting, says how many it left, and keeps a picked category', async () => {
    const { rowId } = await heldRow(1, 101, { category: null });

    expect((await approve({ ids: [rowId] })).body).toEqual({ approved: 0, held: 1 });
    expect((await approve({ ids: [rowId], categoryId })).body).toEqual({ approved: 0, held: 1 });

    expect(await stored(rowId)).toEqual({ is_verified: false, category_id: categoryId });
    expect(await expenseIn(1)).toBe(0);
  });

  it('an edit that confirms the row is refused with the reason; other edits go through', async () => {
    const { rowId } = await heldRow(2, 102);

    const refused = await as(request(server()).put(`/transactions/${rowId}`))
      .send({ isVerified: true })
      .expect(409);
    expect(refused.body.error).toMatchObject({ code: 'STATEMENT_AWAITS_CHECK' });
    await as(request(server()).put(`/transactions/${rowId}`))
      .send({ comments: 'Wireless Buds' })
      .expect(200);

    expect((await stored(rowId)).is_verified).toBe(false);
    expect(await expenseIn(2)).toBe(0);
  });

  it('a bulk edit that confirms skips the row', async () => {
    const { rowId } = await heldRow(3, 103);

    const res = await as(request(server()).post('/transactions/bulk-update'))
      .send({ ids: [rowId], updates: { isVerified: true } })
      .expect(200);

    expect(res.body).toEqual([]);
    expect((await stored(rowId)).is_verified).toBe(false);
    expect(await expenseIn(3)).toBe(0);
  });

  it('a row confirmed before the rule still counts, and can still be edited', async () => {
    const amount = 104;
    const { rowId } = await heldRow(4, amount, { verified: true });

    expect(await expenseIn(4)).toBe(amount);
    await as(request(server()).put(`/transactions/${rowId}`))
      .send({ isVerified: true, comments: 'Wireless Buds' })
      .expect(200);
    expect(await expenseIn(4)).toBe(amount);
  });

  it('a duplicate kept on a held statement waits in Review instead of counting', async () => {
    const { rowId } = await heldRow(5, 105, { verified: true });
    await dataSource.query('UPDATE transactions SET is_duplicate = true WHERE id = $1', [rowId]);

    await as(request(server()).post(`/transactions/${rowId}/unmark-duplicate`)).expect(200);

    expect((await stored(rowId)).is_verified).toBe(false);
    expect(await expenseIn(5)).toBe(0);
  });

  it('a dropped sample turned into a row waits in Review like the statement\'s other rows', async () => {
    const { statementId } = await heldRow(8, 1);
    await dataSource.query('UPDATE statements SET parsing_details = $2 WHERE id = $1', [
      statementId,
      { warnings: ['Row tx#1 dropped: no amount'], droppedSamples: [] },
    ]);

    const converted = await as(
      request(server()).post(`/statements/${statementId}/convert-dropped-sample`),
    )
      .send({
        index: 0,
        transaction: { transactionDate: `${year}-08-15`, debit: 108, counterpartyName: 'ACME Store', categoryId },
      })
      .expect(201);

    expect((await stored(converted.body.transaction.id)).is_verified).toBe(false);
    // Only the seeded row of 1 would count, and it waits too.
    expect(await expenseIn(8)).toBe(0);
  });

  it('after "Confirm discrepancy" the row is confirmed and counts', async () => {
    const amount = 106;
    const { statementId, rowId } = await heldRow(6, amount);

    await as(request(server()).post(`/statements/${statementId}/confirm-balance`)).expect(201);
    expect((await approve({ ids: [rowId] })).body).toEqual({ approved: 1, held: 0 });

    expect(await expenseIn(6)).toBe(amount);
  });

  it('the account balance check books nothing for a waiting row and counts it once after the check', async () => {
    const opening = 1000;
    const spent = 300;
    const created = await as(request(server()).post('/wallets'))
      .send({ name: 'Everyday', type: 'checking', initialBalance: opening })
      .expect(201);
    const walletId = created.body.id as string;
    const { statementId, rowId } = await heldRow(7, spent, { walletId });
    const date = `${year}-07-20`;
    const bank = opening - spent;

    expect((await approve({ ids: [rowId] })).body).toEqual({ approved: 0, held: 1 });
    const refused = await as(request(server()).post(`/wallets/${walletId}/balance-adjustment`))
      .send({ date, balance: bank })
      .expect(409);
    expect(refused.body.error).toMatchObject({ code: 'BALANCE_CHECK_PENDING_REVIEW' });

    await as(request(server()).post(`/statements/${statementId}/confirm-balance`)).expect(201);
    expect((await approve({ ids: [rowId] })).body).toEqual({ approved: 1, held: 0 });

    const check = await as(request(server()).post(`/wallets/${walletId}/balance-check`))
      .send({ date, balance: bank })
      .expect(200);
    expect(check.body).toMatchObject({ ourBalance: bank, difference: 0, matches: true });
    const [{ n }] = await dataSource.query(
      `SELECT COUNT(*)::int AS n FROM transactions WHERE wallet_id = $1 AND transfer_pair_kind = 'adjustment'`,
      [walletId],
    );
    expect(n).toBe(0);
  });
});
