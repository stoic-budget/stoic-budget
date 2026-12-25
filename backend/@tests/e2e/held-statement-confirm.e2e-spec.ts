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
  const partnerEmail = `held-confirm-partner-${Date.now()}@example.com`;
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
      await deleteUserByEmail(dataSource, partnerEmail);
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
    const { statementId, rowId } = await heldRow(1, 101, { category: null });

    const answer = {
      approved: 0,
      held: 1,
      heldStatements: [{ id: statementId, name: 'bank.xlsx' }],
      heldStatementsInTrash: 0,
    };
    expect((await approve({ ids: [rowId] })).body).toEqual(answer);
    expect((await approve({ ids: [rowId], categoryId })).body).toEqual(answer);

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

  it('a bulk edit keeps its other fields on the row and only does not confirm it, as Review', async () => {
    const { rowId } = await heldRow(3, 103);

    const res = await as(request(server()).post('/transactions/bulk-update'))
      .send({ ids: [rowId], updates: { isVerified: true, comments: 'Wireless Buds' } })
      .expect(200);

    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ id: rowId, isVerified: false, comments: 'Wireless Buds' });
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

  it('Review names each statement that kept rows waiting', async () => {
    const first = await heldRow(9, 109);
    const second = await heldRow(9, 1090);

    const { body } = await approve({ ids: [first.rowId, second.rowId] });

    expect(body).toMatchObject({ approved: 0, held: 2 });
    expect(body.heldStatements.map((statement: { id: string }) => statement.id).sort()).toEqual(
      [first.statementId, second.statementId].sort(),
    );
  });

  it('another member’s private row on a held statement is theirs: not counted as held, and the file name is not shown', async () => {
    const fileName = 'member-one-private-bank.xlsx';
    const theirs = await heldRow(9, 119);
    const [shared] = await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          statement_id, amount, debit, currency, is_verified, category_id, category_source)
       SELECT transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
              statement_id, 1190, 1190, currency, false, category_id, category_source
         FROM transactions WHERE id = $1
       RETURNING id`,
      [theirs.rowId],
    );
    const partner = await registerAccount(app, partnerEmail, 'Member Two');
    const invite = await as(request(server()).post(`/workspaces/${owner.workspaceId}/invitations`))
      .send({ email: partner.email, role: 'admin' })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${partner.token}`)
      .expect(200);
    const [{ id: ownerMemberId }] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, owner.userId],
    );
    await dataSource.query('UPDATE statements SET file_name = $2 WHERE id = $1', [
      theirs.statementId,
      fileName,
    ]);
    await dataSource.query(
      'UPDATE transactions SET is_private = true, owner_member_id = $2 WHERE id = $1',
      [theirs.rowId, ownerMemberId],
    );
    const approveAs = (account: E2eAccount, ids: string[]) =>
      request(server())
        .post('/review-inbox/transactions/approve')
        .set('Authorization', `Bearer ${account.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send({ ids })
        .expect(200);

    const privateOnly = await approveAs(partner, [theirs.rowId]);
    const both = await approveAs(partner, [theirs.rowId, shared.id]);
    const open = await heldRow(9, 1191);
    const mixed = await approveAs(partner, [shared.id, open.rowId]);
    const byOwner = await approveAs(owner, [theirs.rowId, shared.id]);

    expect(privateOnly.body).toEqual({
      approved: 0,
      held: 0,
      heldStatements: [],
      heldStatementsInTrash: 0,
    });
    // The shared row waits for the hold. Member Two may open the statement, but its file
    // name is Member One's to see: it comes with its id, for a link, and no name.
    expect(both.body).toEqual({
      approved: 0,
      held: 1,
      heldStatements: [{ id: theirs.statementId, name: null }],
      heldStatementsInTrash: 0,
    });
    // With a row of a statement whose name Member Two may read: both linked, one named.
    expect(mixed.body).toMatchObject({ approved: 0, held: 2, heldStatementsInTrash: 0 });
    expect(mixed.body.heldStatements).toHaveLength(2);
    expect(mixed.body.heldStatements).toEqual(
      expect.arrayContaining([
        { id: theirs.statementId, name: null },
        { id: open.statementId, name: 'bank.xlsx' },
      ]),
    );
    expect(JSON.stringify([privateOnly.body, both.body, mixed.body])).not.toContain('member-one');
    // The whole-statement confirm counts the same rows: the shared one, not Member One's private one.
    const wholeAs = (account: E2eAccount) =>
      request(server())
        .post(`/review-inbox/statements/${theirs.statementId}/approve`)
        .set('Authorization', `Bearer ${account.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .expect(200);
    expect((await wholeAs(partner)).body).toEqual({ approved: 0, uncategorized: 0, held: 1 });
    expect((await wholeAs(owner)).body).toEqual({ approved: 0, uncategorized: 0, held: 2 });
    expect(byOwner.body).toEqual({
      approved: 0,
      held: 2,
      heldStatements: [{ id: theirs.statementId, name: fileName }],
      heldStatementsInTrash: 0,
    });
    expect((await stored(theirs.rowId)).is_verified).toBe(false);
    expect((await stored(shared.id)).is_verified).toBe(false);
  });

  it('a held statement in the trash still holds its rows: a bulk edit keeps its other fields, Review counts it', async () => {
    const { statementId, rowId } = await heldRow(9, 129);
    await dataSource.query('UPDATE statements SET deleted_at = now() WHERE id = $1', [statementId]);

    await as(request(server()).post('/transactions/bulk-update'))
      .send({ ids: [rowId], updates: { isVerified: true, comments: 'Wireless Buds' } })
      .expect(200);
    const [row] = await dataSource.query(
      'SELECT is_verified, comments FROM transactions WHERE id = $1',
      [rowId],
    );

    expect(row).toEqual({ is_verified: false, comments: 'Wireless Buds' });
    // In the trash it has no page to open: counted, not named.
    expect((await approve({ ids: [rowId] })).body).toEqual({
      approved: 0,
      held: 1,
      heldStatements: [],
      heldStatementsInTrash: 1,
    });
    expect((await stored(rowId)).is_verified).toBe(false);
  });

  it('a receipt approved onto a held bank row is attached, and the row keeps waiting and says so', async () => {
    const { rowId } = await heldRow(10, 110);
    const [receipt] = await dataSource.query(
      `INSERT INTO receipts
         (user_id, workspace_id, source, subject, sender, received_at, parsed_data, status)
       VALUES ($1, $2, 'scan', 'acme.jpg', 'scan', now(), $3::jsonb, 'draft')
       RETURNING id`,
      [owner.userId, owner.workspaceId, JSON.stringify({ amount: 110, currency, vendor: 'ACME Store' })],
    );

    const approved = await as(request(server()).post(`/receipts/${receipt.id}/approve`))
      .send({ transactionId: rowId })
      .expect(201);

    expect(approved.body).toMatchObject({ attached: true, rowHeld: true, transaction: { id: rowId } });
    expect((await stored(rowId)).is_verified).toBe(false);
    expect(await expenseIn(10)).toBe(0);
  });

  it('a scan settling onto a held bank row in Review leaves that row waiting, and names its statement', async () => {
    const bank = await heldRow(11, 111);
    const [scanStatement] = await dataSource.query(
      `INSERT INTO statements
         (user_id, workspace_id, file_name, file_path, file_type, file_size, file_hash, bank_name, status, currency, parsing_details)
       VALUES ($1, $2, 'acme.jpg', '/dev/null', 'image', 1, md5(random()::text), 'other', 'completed', $3, $4)
       RETURNING id`,
      [owner.userId, owner.workspaceId, currency, { detectedBy: 'receipt-scan' }],
    );
    const [scan] = await dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
          statement_id, amount, debit, currency, is_verified, category_id, category_source)
       VALUES ('2024-11-14', 'ACME Store', 'ACME Store', 'expense', $1, $2, 111, 111, $3, false, $4, 'rule')
       RETURNING id`,
      [owner.workspaceId, scanStatement.id, currency, categoryId],
    );
    await dataSource.query(
      `INSERT INTO receipts
         (user_id, workspace_id, source, subject, sender, received_at, parsed_data, status, statement_id, metadata)
       VALUES ($1, $2, 'scan', 'acme.jpg', 'scan', now(), $3::jsonb, 'draft', $4, $5::jsonb)`,
      [
        owner.userId,
        owner.workspaceId,
        JSON.stringify({ amount: 111, currency, vendor: 'ACME Store' }),
        scanStatement.id,
        JSON.stringify({ transactionMatch: { transactionIds: [bank.rowId] } }),
      ],
    );

    expect((await approve({ ids: [scan.id] })).body).toEqual({
      approved: 1,
      held: 1,
      heldStatements: [{ id: bank.statementId, name: 'bank.xlsx' }],
      heldStatementsInTrash: 0,
    });
    expect((await stored(bank.rowId)).is_verified).toBe(false);
    expect(await expenseIn(11)).toBe(0);
  });

  it('History does not offer to undo an unconfirm on a held statement, and refuses it', async () => {
    const { rowId } = await heldRow(12, 112, { verified: true });
    await as(request(server()).put(`/transactions/${rowId}`)).send({ isVerified: false }).expect(200);

    const history = await as(request(server()).get(`/transactions/${rowId}/history`)).expect(200);
    const unconfirm = history.body.entries.find((entry: { changes: Array<{ field: string }> }) =>
      entry.changes.some(change => change.field === 'confirmed'),
    );

    expect(unconfirm.canUndo).toBe(false);
    await as(request(server()).post(`/transactions/${rowId}/history/${unconfirm.id}/undo`)).expect(409);
    expect((await stored(rowId)).is_verified).toBe(false);
  });

  it('after "Confirm discrepancy" the row is confirmed and counts', async () => {
    const amount = 106;
    const { statementId, rowId } = await heldRow(6, amount);

    await as(request(server()).post(`/statements/${statementId}/confirm-balance`)).expect(201);
    expect((await approve({ ids: [rowId] })).body).toEqual({
      approved: 1,
      held: 0,
      heldStatements: [],
      heldStatementsInTrash: 0,
    });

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

    expect((await approve({ ids: [rowId] })).body).toMatchObject({ approved: 0, held: 1 });
    const refused = await as(request(server()).post(`/wallets/${walletId}/balance-adjustment`))
      .send({ date, balance: bank })
      .expect(409);
    expect(refused.body.error).toMatchObject({ code: 'BALANCE_CHECK_PENDING_REVIEW' });

    await as(request(server()).post(`/statements/${statementId}/confirm-balance`)).expect(201);
    expect((await approve({ ids: [rowId] })).body).toMatchObject({ approved: 1, held: 0 });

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
