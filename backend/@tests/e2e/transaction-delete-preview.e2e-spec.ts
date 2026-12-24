import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { flowsSql, refundSql } from '../../src/common/utils/counted-transactions.util';
import { Transaction } from '../../src/entities/transaction.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * Before one leg of a transfer is deleted, the drawer asks what the delete
 * does to the other leg (#1724): a leg linked by hand stays and counts as
 * income or spending from then on; the leg "transfer to account" booked goes
 * with it. The answer is what the delete then does: each case checks the
 * rows afterwards with the rule every total counts by.
 */
describe('Transaction delete preview (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `delete-preview-${stamp}@example.com`,
    other: `delete-preview-other-${stamp}@example.com`,
    partner: `delete-preview-partner-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let other: E2eAccount;
  let partner: E2eAccount;
  let ownerMemberId: string;
  let spendingCategoryId: string;
  let incomeCategoryId: string;
  const CHECKING = 'Checking Example';
  const SAVINGS = 'Savings Example';
  const CASH = 'Cash Example';
  const DAY = '2026-04-01';

  const as = (account: E2eAccount, req: request.Test, workspaceId = account.workspaceId) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', workspaceId);
  const server = () => app.getHttpServer();

  async function wallet(name: string): Promise<string> {
    const res = await as(
      owner,
      request(server()).post('/wallets').send({ name, currency: 'USD' }),
    ).expect(201);
    return res.body.id as string;
  }

  async function book(
    walletId: string,
    merchant: string,
    amount: number,
    direction: 'in' | 'out',
    categoryId = direction === 'in' ? incomeCategoryId : spendingCategoryId,
  ): Promise<string> {
    const statement = await as(owner, request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'USD')
      .field('merchant', merchant)
      .field('categoryId', categoryId)
      .field('date', DAY)
      .field('walletId', walletId)
      .field('direction', direction)
      .field('allowDuplicates', 'true')
      .expect(201);
    const listed = await as(
      owner,
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return listed.body.data[0].id as string;
  }

  async function link(id: string, otherId: string) {
    await as(owner, request(server()).post(`/transactions/${id}/link-transfer`))
      .send({ otherId })
      .expect(200);
  }

  const preview = (id: string, account = owner, workspaceId = account.workspaceId) =>
    as(account, request(server()).get(`/transactions/${id}/delete-preview`), workspaceId);

  /** How the row counts now, by the rule every income and spending total uses. */
  async function countedNow(id: string): Promise<{ counts: boolean; refund: boolean }> {
    const [row] = await dataSource.query(
      `SELECT ${flowsSql('t')} AS counts, ${refundSql('t')} AS refund FROM transactions t WHERE t.id = $1`,
      [id],
    );
    return row;
  }

  const remove = (id: string) =>
    as(owner, request(server()).delete(`/transactions/${id}`)).expect(204);

  const reload = (id: string) => dataSource.getRepository(Transaction).findOneBy({ id });

  let checkingId: string;
  let savingsId: string;
  let cashId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, emails.owner, 'Member One');
    other = await registerAccount(app, emails.other, 'Member Two');
    partner = await registerAccount(app, emails.partner, 'Member Three');
    const invite = await as(
      owner,
      request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
    )
      .send({ email: partner.email, role: 'admin' })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${partner.token}`)
      .expect(200);
    [{ id: ownerMemberId }] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, owner.userId],
    );
    const spending = await as(owner, request(server()).get('/categories?type=expense')).expect(200);
    spendingCategoryId = spending.body[0].id;
    const income = await as(owner, request(server()).get('/categories?type=income')).expect(200);
    incomeCategoryId = income.body[0].id;
    checkingId = await wallet(CHECKING);
    savingsId = await wallet(SAVINGS);
    cashId = await wallet(CASH);
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  it('names the out leg that stays and counts as spending, and the delete leaves it so', async () => {
    const outId = await book(checkingId, 'Move to savings', 500, 'out');
    const inId = await book(savingsId, 'From checking', 500, 'in');
    await link(outId, inId);

    const { body } = await preview(inId).expect(200);

    expect(body.deletedWith).toEqual([]);
    expect(body.released).toHaveLength(1);
    expect(body.released[0]).toMatchObject({
      id: outId,
      currency: 'USD',
      side: 'out',
      account: CHECKING,
      countsAs: 'spending',
    });
    expect(Number(body.released[0].amount)).toBe(500);
    // No merchant: the sentence needs the money and the account, nothing else.
    expect(body.released[0]).not.toHaveProperty('counterpartyName');

    await remove(inId);
    expect(await reload(outId)).toMatchObject({ transferPairId: null });
    expect(await countedNow(outId)).toEqual({ counts: true, refund: false });
  });

  it('names the in leg that stays and counts as income', async () => {
    const outId = await book(checkingId, 'Card top-up', 200, 'out');
    const inId = await book(savingsId, 'Card top-up', 200, 'in');
    await link(outId, inId);

    const { body } = await preview(outId).expect(200);

    expect(body.released).toEqual([
      expect.objectContaining({ id: inId, side: 'in', account: SAVINGS, countsAs: 'income' }),
    ]);
  });

  it('says an in leg on a spending category comes back as a refund', async () => {
    const outId = await book(checkingId, 'Move out', 80, 'out');
    const inId = await book(savingsId, 'Move in', 80, 'in', spendingCategoryId);
    await link(outId, inId);

    const { body } = await preview(outId).expect(200);

    expect(body.released).toEqual([expect.objectContaining({ id: inId, countsAs: 'refund' })]);
  });

  it('says a leg still waiting in Review counts nowhere yet', async () => {
    const outId = await book(checkingId, 'Move to savings', 60, 'out');
    const inId = await book(savingsId, 'From checking', 60, 'in');
    await link(outId, inId);
    await dataSource.getRepository(Transaction).update(outId, { isVerified: false });

    const { body } = await preview(inId).expect(200);

    expect(body.released).toEqual([
      expect.objectContaining({ id: outId, countsAs: null, inReview: true }),
    ]);
  });

  it('names the mirror leg "transfer to account" booked as deleted with the row', async () => {
    const withdrawalId = await book(checkingId, 'ATM withdrawal', 120, 'out');
    const moved = await as(
      owner,
      request(server()).post(`/transactions/${withdrawalId}/transfer-to-account`),
    )
      .send({ walletId: cashId })
      .expect(200);
    const mirrorId = moved.body.createdId as string;

    const original = (await preview(withdrawalId).expect(200)).body;
    expect(original.released).toEqual([]);
    expect(original.deletedWith).toEqual([
      expect.objectContaining({ id: mirrorId, side: 'in', account: CASH }),
    ]);

    // The mirror deleted on its own releases the row it mirrored.
    const mirror = (await preview(mirrorId).expect(200)).body;
    expect(mirror.deletedWith).toEqual([]);
    expect(mirror.released).toEqual([
      expect.objectContaining({ id: withdrawalId, side: 'out', countsAs: 'spending' }),
    ]);

    await remove(withdrawalId);
    expect(await reload(mirrorId)).toBeNull();
  });

  it('says a full repayment goes back to its own category, as income, once its expense is deleted', async () => {
    const expenseId = await book(checkingId, 'ACME Store - Concert Tickets', 300, 'out');
    // Booked as income; linking files it under the expense's category, the delete puts it back (#1808).
    const repaymentId = await book(savingsId, 'Member Two paid back', 300, 'in');
    await as(owner, request(server()).post(`/transactions/${repaymentId}/link-reimbursement`))
      .send({ expenseId })
      .expect(200);
    expect(await reload(repaymentId)).toMatchObject({ categoryId: spendingCategoryId });

    const { body } = await preview(expenseId).expect(200);

    expect(body.released).toEqual([
      expect.objectContaining({ id: repaymentId, side: 'in', countsAs: 'income', inReview: false }),
    ]);
    await remove(expenseId);
    expect(await reload(repaymentId)).toMatchObject({ categoryId: incomeCategoryId });
    expect(await countedNow(repaymentId)).toEqual({ counts: true, refund: false });
  });

  it('says a full repayment filed under a spending category stays a refund', async () => {
    const expenseId = await book(checkingId, 'ACME Store - Desk', 150, 'out');
    // Already under a spending category: linking leaves it, so the delete has nothing to put back.
    const repaymentId = await book(savingsId, 'ACME Store - Desk returned', 150, 'in', spendingCategoryId);
    await as(owner, request(server()).post(`/transactions/${repaymentId}/link-reimbursement`))
      .send({ expenseId })
      .expect(200);

    const { body } = await preview(expenseId).expect(200);

    expect(body.released).toEqual([expect.objectContaining({ id: repaymentId, countsAs: 'refund' })]);
    await remove(expenseId);
    expect(await countedNow(repaymentId)).toEqual({ counts: true, refund: true });
  });

  it('names the partial repayments of the leg that stays, which count from then on', async () => {
    const outId = await book(checkingId, 'Move to savings', 400, 'out');
    const inId = await book(savingsId, 'From checking', 400, 'in');
    await link(outId, inId);
    const repaymentId = await book(savingsId, 'Member Two paid back part', 100, 'in');
    // Linked while the expense was not yet a transfer leg; left out while it is one.
    await dataSource.getRepository(Transaction).update(repaymentId, { reimbursementOfId: outId });
    expect((await countedNow(repaymentId)).counts).toBe(false);

    const { body } = await preview(inId).expect(200);

    expect(body.released).toEqual([expect.objectContaining({ id: outId, countsAs: 'spending' })]);
    expect(body.repaymentsCounting).toEqual([
      expect.objectContaining({ id: repaymentId, side: 'in', account: SAVINGS, countsAs: 'refund' }),
    ]);
    expect(Number(body.repaymentsCounting[0].amount)).toBe(100);
    await remove(inId);
    expect(await countedNow(repaymentId)).toEqual({ counts: true, refund: true });
  });

  /** An expense (`amount`) with a $100 partial repayment linked by hand, booked as `repaymentCategory`. */
  async function expenseWithPartialRepayment(repaymentCategory?: string, amount = 400) {
    const expenseId = await book(checkingId, 'ACME Store - Bike', amount, 'out');
    const repaymentId = await book(
      savingsId,
      'Member Two paid back part',
      100,
      'in',
      repaymentCategory,
    );
    const linked = await as(
      owner,
      request(server()).post(`/transactions/${repaymentId}/link-reimbursement`),
    )
      .send({ expenseId })
      .expect(200);
    expect(linked.body.full).toBe(false);
    return { expenseId, repaymentId };
  }

  it('names a partial repayment of the deleted leg, which then counts as income', async () => {
    const { expenseId, repaymentId } = await expenseWithPartialRepayment();
    const inId = await book(cashId, 'From checking', 400, 'in');
    await link(expenseId, inId);
    // Left out while its expense is a transfer leg.
    expect((await countedNow(repaymentId)).counts).toBe(false);

    const { body } = await preview(expenseId).expect(200);

    expect(body.released).toEqual([expect.objectContaining({ id: inId, countsAs: 'income' })]);
    expect(body.repaymentsCounting).toEqual([]);
    expect(body.repaymentsReleased).toEqual([
      expect.objectContaining({ id: repaymentId, side: 'in', account: SAVINGS, countsAs: 'income' }),
    ]);
    expect(Number(body.repaymentsReleased[0].amount)).toBe(100);
    await remove(expenseId);
    expect(await reload(repaymentId)).toMatchObject({
      reimbursementOfId: null,
      categoryId: incomeCategoryId,
    });
    expect(await countedNow(repaymentId)).toEqual({ counts: true, refund: false });
  });

  it('says a partial repayment of the deleted leg filed under a spending category counts as a refund', async () => {
    const { expenseId, repaymentId } = await expenseWithPartialRepayment(spendingCategoryId);
    const inId = await book(cashId, 'From checking', 400, 'in');
    await link(expenseId, inId);

    const { body } = await preview(expenseId).expect(200);

    expect(body.repaymentsReleased).toEqual([
      expect.objectContaining({ id: repaymentId, countsAs: 'refund' }),
    ]);
    await remove(expenseId);
    expect(await countedNow(repaymentId)).toEqual({ counts: true, refund: true });
  });

  it('names a partial repayment of a row moved to another account, deleted with its mirror', async () => {
    // An amount no row in Cash has, so a mirror is booked rather than an existing row linked.
    const { expenseId, repaymentId } = await expenseWithPartialRepayment(undefined, 430);
    const moved = await as(
      owner,
      request(server()).post(`/transactions/${expenseId}/transfer-to-account`),
    )
      .send({ walletId: cashId })
      .expect(200);
    const mirrorId = moved.body.createdId as string;
    expect((await countedNow(repaymentId)).counts).toBe(false);

    const { body } = await preview(expenseId).expect(200);

    expect(body.deletedWith).toEqual([expect.objectContaining({ id: mirrorId })]);
    expect(body.repaymentsReleased).toEqual([
      expect.objectContaining({ id: repaymentId, countsAs: 'income' }),
    ]);
    await remove(expenseId);
    expect(await countedNow(repaymentId)).toEqual({ counts: true, refund: false });
  });

  it("does not name another member's private repayment of the deleted leg", async () => {
    const { expenseId, repaymentId } = await expenseWithPartialRepayment();
    const inId = await book(cashId, 'From checking', 400, 'in');
    await link(expenseId, inId);
    const [{ id: partnerMemberId }] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, partner.userId],
    );
    await dataSource
      .getRepository(Transaction)
      .update(repaymentId, { isPrivate: true, ownerMemberId: partnerMemberId });

    expect((await preview(expenseId).expect(200)).body.repaymentsReleased).toEqual([]);
    expect(
      (await preview(expenseId, partner, owner.workspaceId).expect(200)).body.repaymentsReleased,
    ).toEqual([expect.objectContaining({ id: repaymentId })]);
  });

  it('names the fee booked beside the transfer, deleted with the pair', async () => {
    const outId = await book(checkingId, 'Move to savings', 500, 'out');
    const inId = await book(savingsId, 'From checking', 498, 'in');
    await as(owner, request(server()).post(`/transactions/${outId}/link-transfer`))
      .send({ otherId: inId, bookFee: true })
      .expect(200);
    const fee = await dataSource
      .getRepository(Transaction)
      .findOneByOrFail({ transferFeeOfId: outId });

    const { body } = await preview(inId).expect(200);

    expect(body.feesDeleted).toEqual([
      expect.objectContaining({ id: fee.id, side: 'out', countsAs: null }),
    ]);
    expect(Number(body.feesDeleted[0].amount)).toBe(2);
    await remove(inId);
    expect(await reload(fee.id)).toBeNull();
  });

  it("says another member's private row is not this person's to delete, and nothing more", async () => {
    const id = await book(checkingId, 'ACME Store - Ring', 90, 'out');
    await dataSource
      .getRepository(Transaction)
      .update(id, { isPrivate: true, ownerMemberId });

    const { body } = await preview(id, partner, owner.workspaceId).expect(200);

    expect(body).toEqual({
      writable: false,
      released: [],
      deletedWith: [],
      feesDeleted: [],
      repaymentsCounting: [],
      repaymentsReleased: [],
    });
    await as(partner, request(server()).delete(`/transactions/${id}`), owner.workspaceId).expect(
      404,
    );
  });

  it("says the same when only the other leg is another member's private row", async () => {
    const outId = await book(checkingId, 'Move to savings', 70, 'out');
    const inId = await book(savingsId, 'From checking', 70, 'in');
    await link(outId, inId);
    await dataSource
      .getRepository(Transaction)
      .update(outId, { isPrivate: true, ownerMemberId });

    const { body } = await preview(inId, partner, owner.workspaceId).expect(200);

    expect(body.writable).toBe(false);
    expect(body.released).toEqual([]);
    // Its owner may delete it, and is told what becomes of the other leg.
    expect((await preview(inId).expect(200)).body.released).toEqual([
      expect.objectContaining({ id: outId }),
    ]);
  });

  it('answers nothing for a row with no pair', async () => {
    const id = await book(checkingId, 'ACME Store - Wireless Buds', 40, 'out');

    expect((await preview(id).expect(200)).body).toEqual({
      writable: true,
      released: [],
      deletedWith: [],
      feesDeleted: [],
      repaymentsCounting: [],
      repaymentsReleased: [],
    });
  });

  it("refuses another workspace's row as not found", async () => {
    const id = await book(checkingId, 'ACME Store - Desk Lamp', 25, 'out');

    await preview(id, other).expect(404);
  });
});
