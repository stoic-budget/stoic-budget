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

  /** A statement of one row of its own. */
  async function rowOnStatement(amount: number, date: string) {
    const statement = await call('post', '/statements/manual-expense')
      .field('amount', String(amount))
      .field('currency', 'USD')
      .field('merchant', vendor)
      .field('categoryId', categoryId)
      .field('date', date)
      .expect(201);
    const listed = await call('get', `/transactions?statementId=${statement.body.id}`).expect(200);
    return { rowId: listed.body.data[0].id as string, statementId: statement.body.id as string };
  }

  /** A statement of one row of its own, with a receipt approved onto that row. */
  async function approvedOnRow(amount: number, date: string) {
    const { rowId, statementId } = await rowOnStatement(amount, date);
    const receiptId = await receiptApprovedOnto(rowId, amount, date);
    return { rowId, receiptId, statementId };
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
  /** Rows of this amount that count: not flagged a duplicate. */
  const counted = async (amount: number) =>
    (
      await ctx.dataSource.query(
        'SELECT id FROM transactions WHERE workspace_id = $1 AND amount = $2 AND NOT is_duplicate',
        [ctx.owner.workspaceId, amount],
      )
    ).map((row: { id: string }) => row.id as string);
  /** A receipt in Review, parsed but neither approved nor matched yet. */
  async function receiptInReview(amount: number, date: string, metadata: unknown = null) {
    const parsed = { amount, currency: 'USD', date, vendor, transactionType: 'expense' };
    const [{ id }] = await ctx.dataSource.query(
      `INSERT INTO receipts
         (user_id, workspace_id, source, subject, sender, received_at, parsed_data, status, metadata)
       VALUES ($1, $2, 'scan', 'buds.jpg', 'scan', now(), $3::jsonb, 'reviewed', $4::jsonb)
       RETURNING id`,
      [ctx.owner.userId, ctx.owner.workspaceId, JSON.stringify(parsed), JSON.stringify(metadata)],
    );
    return id as string;
  }
  /** A table of one row and the URL that converts it to a statement. */
  async function tableWithRow(name: string, amount: number, date: string) {
    const tableId = (await call('post', '/custom-tables', { name }).expect(201)).body.id;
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
      data: { [keys.Date]: date, [keys.Amount]: amount, [keys.Vendor]: vendor },
    }).expect(201);
    return `/custom-tables/${tableId}/convert-to-statement`;
  }
  const rowOf = async (statementId: string) =>
    (
      await ctx.dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [
        statementId,
      ])
    )[0].id as string;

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
    const url = await tableWithRow('Shop costs', 25, '2026-11-06');
    const { statementId } = (await call('post', url).expect(201)).body;
    const rowId = await rowOf(statementId);
    const receiptId = await receiptApprovedOnto(rowId, 25, '2026-11-06');

    await call('post', url).expect(201);

    expect(await rowExists(rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('after a table converted again, Approve with no row picked attaches to the new row, not a second expense', async () => {
    const url = await tableWithRow('Shop costs again', 51, '2026-08-02');
    const { statementId } = (await call('post', url).expect(201)).body;
    const receiptId = await receiptApprovedOnto(await rowOf(statementId), 51, '2026-08-02');
    await call('post', url).expect(201);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
    const replaced = await rowOf(statementId);

    // As Review's one-click Approve and the MCP tool send it: no row.
    const approved = await call('post', `/receipts/${receiptId}/approve`, {}).expect(201);

    expect(approved.body.attached).toBe(true);
    expect(await receiptOf(receiptId)).toEqual({ transaction_id: replaced, status: 'approved' });
    expect(await counted(51)).toEqual([replaced]);
  });

  it('after a statement read again, Approve with no row picked attaches to the row read again', async () => {
    const { rowId, receiptId, statementId } = await approvedOnRow(41, '2026-09-02');
    await ctx.dataSource.transaction(manager =>
      clearRowsForReread(
        manager.getRepository(Transaction),
        statementId,
        ctx.owner.workspaceId,
        'replace',
      ),
    );
    expect(await rowExists(rowId)).toBe(false);
    // The reading brings the same row back into the statement.
    const { rowId: again } = await rowOnStatement(41, '2026-09-02');
    await ctx.dataSource.query('UPDATE transactions SET statement_id = $2 WHERE id = $1', [
      again,
      statementId,
    ]);

    await call('post', `/receipts/${receiptId}/approve`, {}).expect(201);

    expect(await receiptOf(receiptId)).toEqual({ transaction_id: again, status: 'approved' });
    expect(await counted(41)).toEqual([again]);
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
  /** A scan's statement, row and receipt, the receipt then approved onto `rowId`. */
  async function scanApprovedOnto(rowId: string, amount: number, date: string) {
    const parsed = { amount, currency: 'USD', date, vendor, transactionType: 'expense' };
    const { userId, workspaceId } = ctx.owner;
    const [{ id: statementId }] = await ctx.dataSource.query(
      `INSERT INTO statements
         (user_id, workspace_id, file_name, file_path, file_type, file_size, file_hash,
          bank_name, status, currency, parsing_details)
       VALUES ($1, $2, 'scan.jpg', '/dev/null', 'image', 1, md5(random()::text), 'other',
               'completed', 'USD', '{"detectedBy":"receipt-scan"}'::jsonb)
       RETURNING id`,
      [userId, workspaceId],
    );
    const [{ id: scanRowId }] = await ctx.dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type,
          workspace_id, statement_id, amount, debit, currency, is_verified)
       VALUES ($1, $2, $3, 'expense', $4, $5, $6, $6, 'USD', false)
       RETURNING id`,
      [date, vendor, vendor, workspaceId, statementId, amount],
    );
    const [{ id: receiptId }] = await ctx.dataSource.query(
      `INSERT INTO receipts
         (user_id, workspace_id, source, subject, sender, received_at, parsed_data, statement_id, status)
       VALUES ($1, $2, 'scan', 'scan.jpg', 'camera-scan', now(), $3::jsonb, $4, 'draft')
       RETURNING id`,
      [userId, workspaceId, JSON.stringify(parsed), statementId],
    );
    await call('post', `/receipts/${receiptId}/approve`, { transactionId: rowId }).expect(201);
    expect(await counted(amount)).toEqual([rowId]);
    return { scanRowId: scanRowId as string, receiptId: receiptId as string };
  }

  const directDeletes = [
    [
      'an import undone',
      61,
      async ({ statementId }: { rowId: string; statementId: string }) => {
        const batch = {
          workspaceId: ctx.owner.workspaceId,
          target: 'files',
          createdRefs: [{ kind: 'statement', id: statementId }],
          updatedRefs: [],
        } as unknown as ImportBatch;
        await ctx.dataSource.transaction(manager =>
          removeImportBatch(manager, batch, ctx.owner.userId),
        );
      },
    ],
    [
      'a bank sync dropping the pending row',
      62,
      async ({ rowId }: { rowId: string; statementId: string }) => {
        await ctx.dataSource.query(
          `UPDATE transactions SET is_pending = true, document_number = 'ACT-S:AUTH-2' WHERE id = $1`,
          [rowId],
        );
        const account = { id: 'ACT-S', name: 'Checking', org: 'Demo Bank', currency: 'USD' };
        await ctx.app
          .get(BankSyncPendingService)
          .settle(
            ctx.owner.workspaceId,
            account as BankSyncAccountSetting,
            [],
            'USD',
            new Date('2026-12-05T12:00:00Z'),
          );
      },
    ],
    [
      'a crypto wallet removed',
      63,
      async ({ rowId }: { rowId: string; statementId: string }) => {
        const [{ id }] = await ctx.dataSource.query(
          `INSERT INTO crypto_wallets (workspace_id, address, kind, chain_id, label, connected_by_user_id)
           VALUES ($1, '0x000000000000000000000000000000000000bEEF', 'onchain', 1, 'Example wallet', $2)
           RETURNING id`,
          [ctx.owner.workspaceId, ctx.owner.userId],
        );
        await ctx.dataSource.query('UPDATE transactions SET crypto_wallet_id = $2 WHERE id = $1', [
          rowId,
          id,
        ]);
        await call('delete', `/crypto/wallets/${id}`).expect(200);
      },
    ],
    [
      'a "created" entry undone',
      64,
      async ({ rowId }: { rowId: string; statementId: string }) => {
        const event = await ctx.app.get(AuditService).createEvent({
          workspaceId: ctx.owner.workspaceId,
          actorType: ActorType.USER,
          actorId: ctx.owner.userId,
          entityType: EntityType.TRANSACTION,
          entityId: rowId,
          action: AuditAction.CREATE,
          diff: { before: null, after: { id: rowId } },
        });
        await ctx.app.get(RollbackService).rollback(event, ctx.owner.userId);
      },
    ],
  ] as const;

  it.each(directDeletes)('after %s, a scanned receipt still counts its expense once', async (_, amount, remove) => {
    const row = await rowOnStatement(amount, '2026-10-12');
    const { scanRowId, receiptId } = await scanApprovedOnto(row.rowId, amount, '2026-10-12');

    await remove(row);

    expect(await rowExists(row.rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
    expect(await counted(amount)).toEqual([scanRowId]);

    await call('post', `/receipts/${receiptId}/approve`, {}).expect(201);

    expect(await receiptOf(receiptId)).toEqual({ transaction_id: scanRowId, status: 'approved' });
    expect(await counted(amount)).toEqual([scanRowId]);
  });

  it.each(directDeletes)('%s leaves a mirror leg on a filed return', async (_, base, remove) => {
    const amount = base + 10;
    const row = await rowOnStatement(amount, '2026-10-14');
    const mirror = await rowOnStatement(amount + 0.5, '2026-10-14');
    await ctx.dataSource.query(
      `WITH pair AS (SELECT gen_random_uuid() AS id)
       UPDATE transactions SET transfer_pair_id = (SELECT id FROM pair),
              transfer_pair_source = CASE WHEN id = $2 THEN 'mirror' ELSE 'manual' END
        WHERE id IN ($1, $2)`,
      [row.rowId, mirror.rowId],
    );
    await ctx.dataSource.query('UPDATE transactions SET tax_locked = true, tax_amount = 0 WHERE id = $1', [
      mirror.rowId,
    ]);

    // Refused: thrown, or answered as a failure.
    await remove(row).catch(() => {});

    expect(await rowExists(row.rowId)).toBe(true);
    expect(await rowExists(mirror.rowId)).toBe(true);
  });

  it('a table converted again points a copy of its row at the new one', async () => {
    const url = await tableWithRow('Shop costs with a bank copy', 119, '2026-08-04');
    const { statementId } = (await call('post', url).expect(201)).body;
    const old = await rowOf(statementId);
    // Entered as another amount: a second 119 by hand is refused as a repeat.
    const { rowId: copy } = await rowOnStatement(120, '2026-08-04');
    await ctx.dataSource.query(
      `UPDATE transactions SET amount = 119, debit = 119, is_duplicate = true, duplicate_of_id = $2
        WHERE id = $1`,
      [copy, old],
    );

    await call('post', url).expect(201);

    const again = await rowOf(statementId);
    expect(await counted(119)).toEqual([again]);
    const [{ duplicate_of_id }] = await ctx.dataSource.query(
      'SELECT duplicate_of_id FROM transactions WHERE id = $1',
      [copy],
    );
    expect(duplicate_of_id).toBe(again);
  });

  /** A converted table of two rows, the second with a bank row flagged as its copy. */
  async function convertedWithBankCopy(name: string, amount: number, date: string) {
    const url = await tableWithRow(name, 7, date);
    const tableUrl = url.replace('/convert-to-statement', '');
    const columns = (await call('get', tableUrl).expect(200)).body.columns;
    const key = (title: string) =>
      columns.find((column: { title: string }) => column.title === title).key as string;
    const added = await call('post', `${tableUrl}/rows`, {
      data: { [key('Date')]: date, [key('Amount')]: amount, [key('Vendor')]: vendor },
    }).expect(201);
    const { statementId } = (await call('post', url).expect(201)).body;
    const [{ id: old }] = await ctx.dataSource.query(
      'SELECT id FROM transactions WHERE statement_id = $1 AND amount = $2',
      [statementId, amount],
    );
    // Entered as another amount: a second row by hand is refused as a repeat.
    const { rowId: copy } = await rowOnStatement(amount + 1, date);
    await ctx.dataSource.query(
      `UPDATE transactions SET amount = $3, debit = $3, is_duplicate = true, duplicate_of_id = $2
        WHERE id = $1`,
      [copy, old, amount],
    );
    return { url, rowUrl: `${tableUrl}/rows/${added.body.id}`, key, copy };
  }

  it('a table row removed before converting again lets its copy count', async () => {
    const { url, rowUrl, copy } = await convertedWithBankCopy('Removed row', 131, '2026-08-06');
    await call('delete', rowUrl).expect(200);

    await call('post', url).expect(201);

    expect(await counted(131)).toEqual([copy]);
  });

  it('a table row edited before converting again keeps its copy a copy of the new row', async () => {
    const { url, rowUrl, key, copy } = await convertedWithBankCopy(
      'Edited row',
      141,
      '2026-08-10',
    );
    await call('patch', rowUrl, { data: { [key('Vendor')]: `${vendor} 2` } }).expect(200);

    await call('post', url).expect(201);

    const [{ id: again }] = await ctx.dataSource.query(
      `SELECT id FROM transactions WHERE workspace_id = $1 AND amount = 141 AND id <> $2`,
      [ctx.owner.workspaceId, copy],
    );
    expect(await counted(141)).toEqual([again]);
    const [{ duplicate_of_id }] = await ctx.dataSource.query(
      'SELECT duplicate_of_id FROM transactions WHERE id = $1',
      [copy],
    );
    expect(duplicate_of_id).toBe(again);
  });

  it('an import of more rows than a query takes parameters is undone', async () => {
    const { statementId } = await rowOnStatement(8, '2026-07-01');
    await ctx.dataSource.query(
      `INSERT INTO transactions
         (transaction_date, counterparty_name, payment_purpose, transaction_type,
          workspace_id, statement_id, amount, debit, currency)
       SELECT '2026-07-02', 'Bulk', 'Bulk', 'expense', $1, $2, 1, 1, 'USD'
         FROM generate_series(1, 70000)`,
      [ctx.owner.workspaceId, statementId],
    );
    const batch = {
      workspaceId: ctx.owner.workspaceId,
      target: 'files',
      createdRefs: [{ kind: 'statement', id: statementId }],
      updatedRefs: [],
    } as unknown as ImportBatch;

    await ctx.dataSource.transaction(manager =>
      removeImportBatch(manager, batch, ctx.owner.userId),
    );

    const [{ count }] = await ctx.dataSource.query(
      'SELECT count(*)::int AS count FROM transactions WHERE statement_id = $1',
      [statementId],
    );
    expect(count).toBe(0);
  }, 180_000);

  it('a receipt on the mirror leg of an imported row goes back to Review with it', async () => {
    const { rowId, statementId } = await rowOnStatement(31, '2026-10-02');
    const other = await rowOnStatement(31.5, '2026-10-02');
    // The other row becomes the leg "transfer to account" booked beside it.
    await ctx.dataSource.query(
      `WITH pair AS (SELECT gen_random_uuid() AS id)
       UPDATE transactions SET transfer_pair_id = (SELECT id FROM pair),
              transfer_pair_source = CASE WHEN id = $2 THEN 'mirror' ELSE 'manual' END
        WHERE id IN ($1, $2)`,
      [rowId, other.rowId],
    );
    const receiptId = await receiptApprovedOnto(other.rowId, 31.5, '2026-10-02');
    const batch = {
      workspaceId: ctx.owner.workspaceId,
      target: 'files',
      createdRefs: [{ kind: 'statement', id: statementId }],
      updatedRefs: [],
    } as unknown as ImportBatch;

    await ctx.dataSource.transaction(manager =>
      removeImportBatch(manager, batch, ctx.owner.userId),
    );

    expect(await rowExists(other.rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('a receipt on the loan interest split off a held payment goes back to Review when the payment goes', async () => {
    const payment = await rowOnStatement(45, '2026-09-06');
    // A loan payment is money coming into the loan account; a database trigger
    // would take the interest away from anything else.
    await ctx.dataSource.query(
      `UPDATE transactions SET transaction_type = 'income', credit = amount, debit = NULL
        WHERE id = $1`,
      [payment.rowId],
    );
    const interest = await approvedOnRow(5, '2026-09-06');
    await ctx.dataSource.query(
      `UPDATE transactions SET loan_interest_of_id = $2 WHERE id = $1`,
      [interest.rowId, payment.rowId],
    );
    await ctx.dataSource.query(
      `UPDATE transactions SET is_duplicate = true, duplicate_match_type = $2 WHERE id = $1`,
      [payment.rowId, HELD_FOR_REREAD],
    );

    expect(await rowExists(interest.rowId)).toBe(true);

    await ctx.app.get(LoanInterestCarryService).reattach(ctx.owner.workspaceId, payment.statementId);

    expect(await rowExists(payment.rowId)).toBe(false);
    expect(await rowExists(interest.rowId)).toBe(false);
    expect(await receiptOf(interest.receiptId)).toEqual(backInReview);
  });

  it('removing a crypto wallet sends the receipt on one of its rows back to Review', async () => {
    const { rowId, receiptId } = await approvedOnRow(44, '2026-09-05');
    const [{ id: walletId }] = await ctx.dataSource.query(
      `INSERT INTO crypto_wallets (workspace_id, address, kind, chain_id, label, connected_by_user_id)
       VALUES ($1, '0x000000000000000000000000000000000000dEaD', 'onchain', 1, 'Example wallet', $2)
       RETURNING id`,
      [ctx.owner.workspaceId, ctx.owner.userId],
    );
    await ctx.dataSource.query('UPDATE transactions SET crypto_wallet_id = $2 WHERE id = $1', [
      rowId,
      walletId,
    ]);

    await call('delete', `/crypto/wallets/${walletId}`).expect(200);

    expect(await rowExists(rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('a bank sync removing a pending row waits for an approve of its suggested match, with no deadlock', async () => {
    const { rowId } = await rowOnStatement(46, '2026-09-07');
    await ctx.dataSource.query(
      `UPDATE transactions SET is_pending = true, document_number = 'ACT-X:AUTH-8' WHERE id = $1`,
      [rowId],
    );
    const receiptId = await receiptInReview(46, '2026-09-07', {
      transactionMatch: { transactionIds: [rowId] },
    });
    const ws = ctx.owner.workspaceId;
    const account = { id: 'ACT-X', name: 'Checking', org: 'Demo Bank', currency: 'USD' };
    // As approveOnce does it: the receipt locked first, then the row confirmed and linked.
    const approve = ctx.dataSource.createQueryRunner();
    await approve.connect();
    await approve.startTransaction();
    const errors: string[] = [];
    await approve.query('SELECT id FROM receipts WHERE id = $1 FOR UPDATE', [receiptId]);
    const [{ pid }] = await approve.query('SELECT pg_backend_pid() AS pid');
    const syncing = ctx.app
      .get(BankSyncPendingService)
      .settle(ws, account as BankSyncAccountSetting, [], 'USD', new Date('2026-12-07T12:00:00Z'))
      .catch((error: Error) => errors.push(`sync: ${error.message}`));
    // Until the sync waits on the receipt this approve holds.
    for (let tries = 0; tries < 100; tries += 1) {
      const [blocked] = await ctx.dataSource.query(
        'SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))',
        [pid],
      );
      if (blocked) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    try {
      await approve.query('UPDATE transactions SET is_verified = true WHERE id = $1', [rowId]);
      await approve.query(
        `UPDATE receipts SET status = 'approved', transaction_id = $2 WHERE id = $1`,
        [receiptId, rowId],
      );
      await approve.commitTransaction();
    } catch (error) {
      errors.push(`approve: ${(error as Error).message}`);
      await approve.rollbackTransaction();
    } finally {
      await approve.release();
    }
    await syncing;

    expect(errors).toEqual([]);
    expect(await rowExists(rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });
});
