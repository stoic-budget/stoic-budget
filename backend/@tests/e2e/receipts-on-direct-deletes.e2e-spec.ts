import { ActorType, AuditAction, EntityType } from '../../src/entities/audit-event.entity';
import type { ImportBatch } from '../../src/entities/import-batch.entity';
import { Transaction } from '../../src/entities/transaction.entity';
import { AuditService } from '../../src/modules/audit/audit.service';
import { RollbackService } from '../../src/modules/audit/rollback/rollback.service';
import type { BankSyncAccountSetting } from '../../src/modules/bank-sync/bank-sync.config';
import { BankSyncPendingService } from '../../src/modules/bank-sync/bank-sync-pending.service';
import { removeImportBatch } from '../../src/modules/entity-imports/helpers/import-undo';
import { HELD_FOR_REREAD } from '../../src/modules/loans/loan-interest-carry';
import { LoanInterestCarryService } from '../../src/modules/loans/loan-interest-carry.service';
import { clearRowsForReread } from '../../src/modules/statements/reread-rows';
import { type ContractApp, startContractApp } from './helpers/contract-app';
import { deleteUserByEmail } from './helpers/e2e-app';

/**
 * A receipt approved onto a bank row goes back to Review whichever way the row
 * is removed (#1884), not only through the transaction delete (#1800): left
 * "Approved" with no row, it could be neither booked nor attached again.
 */
describe('Receipts on rows removed straight away (e2e)', () => {
  const email = `receipt-row-gone-${Date.now()}@example.com`;
  const vendor = 'ACME Store - Wireless Buds';
  let ctx: ContractApp;
  let categoryId: string;
  const call: ContractApp['call'] = (...args) => ctx.call(...args);

  /** A statement of one row of its own, with a receipt approved onto that row. */
  async function approvedOnRow(amount: number, date: string) {
    const statement = await call('post', '/statements/manual-expense')
      .field('amount', String(amount))
      .field('currency', 'USD')
      .field('merchant', vendor)
      .field('categoryId', categoryId)
      .field('date', date)
      .expect(201);
    const listed = await call('get', `/transactions?statementId=${statement.body.id}`).expect(200);
    const rowId: string = listed.body.data[0].id;
    const receiptId = await receiptApprovedOnto(rowId, amount, date);
    return { rowId, receiptId, statementId: statement.body.id as string };
  }

  async function receiptApprovedOnto(rowId: string, amount: number, date: string) {
    const parsed = { amount, currency: 'USD', date, vendor, transactionType: 'expense' };
    const [{ id }] = await ctx.dataSource.query(
      `INSERT INTO receipts
         (user_id, workspace_id, source, subject, sender, received_at, parsed_data, status)
       VALUES ($1, $2, 'scan', 'buds.jpg', 'scan', now(), $3::jsonb, 'draft')
       RETURNING id`,
      [ctx.owner.userId, ctx.owner.workspaceId, JSON.stringify(parsed)],
    );
    await call('post', `/receipts/${id}/approve`, { transactionId: rowId }).expect(201);
    expect(await receiptOf(id)).toEqual({ transaction_id: rowId, status: 'approved' });
    return id as string;
  }

  const receiptOf = async (id: string) =>
    (
      await ctx.dataSource.query('SELECT transaction_id, status FROM receipts WHERE id = $1', [id])
    )[0];
  const rowExists = (id: string) =>
    ctx.dataSource.getRepository(Transaction).exists({ where: { id } });
  const backInReview = { transaction_id: null, status: 'reviewed' };

  beforeAll(async () => {
    ctx = await startContractApp(email, 'Member One');
    categoryId = (await call('get', '/categories?type=expense').expect(200)).body[0].id;
  });

  afterAll(async () => {
    if (ctx) {
      await deleteUserByEmail(ctx.dataSource, email);
      await ctx.app.close();
    }
  });

  it('an import undone sends the receipt on its row back to Review', async () => {
    const { rowId, receiptId, statementId } = await approvedOnRow(21, '2026-11-02');
    const batch = {
      workspaceId: ctx.owner.workspaceId,
      target: 'files',
      createdRefs: [{ kind: 'statement', id: statementId }],
      updatedRefs: [],
    } as unknown as ImportBatch;

    await ctx.dataSource.transaction(manager =>
      removeImportBatch(manager, batch, ctx.owner.userId),
    );

    expect(await rowExists(rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('a statement read again from scratch sends the receipt on a replaced row back to Review', async () => {
    const { rowId, receiptId, statementId } = await approvedOnRow(22, '2026-11-03');

    await ctx.dataSource.transaction(manager =>
      clearRowsForReread(
        manager.getRepository(Transaction),
        statementId,
        ctx.owner.workspaceId,
        'replace',
      ),
    );

    expect(await rowExists(rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('a held loan payment the carry removes sends its receipt back to Review', async () => {
    const { rowId, receiptId, statementId } = await approvedOnRow(23, '2026-11-04');
    await ctx.dataSource.query(
      `UPDATE transactions SET is_duplicate = true, duplicate_match_type = $2 WHERE id = $1`,
      [rowId, HELD_FOR_REREAD],
    );

    await ctx.app.get(LoanInterestCarryService).reattach(ctx.owner.workspaceId, statementId);

    expect(await rowExists(rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('a pending row the bank never booked sends its receipt back to Review when the sync removes it', async () => {
    const { rowId, receiptId } = await approvedOnRow(24, '2026-11-05');
    const account = { id: 'ACT-R', name: 'Checking', org: 'Demo Bank', currency: 'USD' };
    await ctx.dataSource.query(
      `UPDATE transactions SET is_pending = true, document_number = 'ACT-R:AUTH-1' WHERE id = $1`,
      [rowId],
    );

    // A month on, the bank lists nothing for it any more: the hold lapsed.
    const settled = await ctx.app
      .get(BankSyncPendingService)
      .settle(
        ctx.owner.workspaceId,
        account as BankSyncAccountSetting,
        [],
        'USD',
        new Date('2026-12-05T12:00:00Z'),
      );

    expect(settled.removed).toBe(1);
    expect(await rowExists(rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('a table converted again sends the receipt on a replaced row back to Review', async () => {
    const tableId = (await call('post', '/custom-tables', { name: 'Shop costs' }).expect(201)).body
      .id;
    const keys: Record<string, string> = {};
    for (const [title, type] of [
      ['Date', 'date'],
      ['Amount', 'number'],
      ['Vendor', 'text'],
    ]) {
      keys[title] = (
        await call('post', `/custom-tables/${tableId}/columns`, { title, type }).expect(201)
      ).body.key;
    }
    await call('post', `/custom-tables/${tableId}/rows`, {
      data: { [keys.Date]: '2026-11-06', [keys.Amount]: 25, [keys.Vendor]: vendor },
    }).expect(201);
    const url = `/custom-tables/${tableId}/convert-to-statement`;
    const { statementId } = (await call('post', url).expect(201)).body;
    const [row] = await ctx.dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [
      statementId,
    ]);
    const receiptId = await receiptApprovedOnto(row.id, 25, '2026-11-06');

    await call('post', url).expect(201);

    expect(await rowExists(row.id)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('undoing the "created" entry of a row sends the receipt approved onto it back to Review', async () => {
    const { rowId, receiptId } = await approvedOnRow(26, '2026-11-07');
    const event = await ctx.app.get(AuditService).createEvent({
      workspaceId: ctx.owner.workspaceId,
      actorType: ActorType.USER,
      actorId: ctx.owner.userId,
      entityType: EntityType.TRANSACTION,
      entityId: rowId,
      action: AuditAction.CREATE,
      diff: { before: null, after: { id: rowId } },
    });

    const result = await ctx.app.get(RollbackService).rollback(event, ctx.owner.userId);

    expect(result).toMatchObject({ success: true });
    expect(await rowExists(rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });
});
