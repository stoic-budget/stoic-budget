import type { ImportBatch } from '../../src/entities/import-batch.entity';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import type { BankSyncAccountSetting } from '../../src/modules/bank-sync/bank-sync.config';
import { BankSyncPendingService } from '../../src/modules/bank-sync/bank-sync-pending.service';
import { removeImportBatch } from '../../src/modules/entity-imports/helpers/import-undo';
import { approveScanReceipt } from '../../src/modules/review-inbox/scan-receipt-close';
import { clearRowsForReread } from '../../src/modules/statements/reread-rows';
import { type ContractApp, startContractApp } from './helpers/contract-app';
import { deleteUserByEmail, registerAccount } from './helpers/e2e-app';

/**
 * #1884, the rest of the paths that delete a row a receipt may be approved onto
 * (transfer fees, an unlinked mirror leg, loan interest joined back, a bill
 * payment removed), and the races of an approve with a delete or with another
 * approve: the receipt ends in Review or on a row, never "Approved" on nothing.
 */
describe('Receipts on fees, unlinks and racing approves (e2e)', () => {
  const email = `receipt-fees-${Date.now()}@example.com`;
  const memberEmail = `receipt-fees-member-${Date.now()}@example.com`;
  const vendor = 'ACME Store - Wireless Buds';
  let ctx: ContractApp;
  let categoryId: string;
  const call: ContractApp['call'] = (...args) => ctx.call(...args);
  const backInReview = { transaction_id: null, status: 'reviewed' };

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
  async function receipt(
    amount: number,
    date: string,
    { status = 'reviewed', metadata = null as unknown, currency = 'USD' } = {},
  ) {
    const parsed = { amount, currency, date, vendor, transactionType: 'expense' };
    const [{ id }] = await ctx.dataSource.query(
      `INSERT INTO receipts
         (user_id, workspace_id, source, subject, sender, received_at, parsed_data, status, metadata)
       VALUES ($1, $2, 'scan', 'buds.jpg', 'scan', now(), $3::jsonb, $4, $5::jsonb)
       RETURNING id`,
      [
        ctx.owner.userId,
        ctx.owner.workspaceId,
        JSON.stringify(parsed),
        status,
        metadata === null ? null : JSON.stringify(metadata),
      ],
    );
    return id as string;
  }
  async function approvedOnto(rowId: string, amount: number, date: string, currency = 'USD') {
    const id = await receipt(amount, date, { status: 'draft', currency });
    await call('post', `/receipts/${id}/approve`, { transactionId: rowId }).expect(201);
    expect(await receiptOf(id)).toEqual({ transaction_id: rowId, status: 'approved' });
    return id;
  }
  const receiptOf = async (id: string) =>
    (
      await ctx.dataSource.query('SELECT transaction_id, status FROM receipts WHERE id = $1', [id])
    )[0];
  const rowExists = (id: string) =>
    ctx.dataSource.getRepository(Transaction).exists({ where: { id } });
  const pair = (a: string, b: string, mirror?: string) =>
    ctx.dataSource.query(
      `WITH pair AS (SELECT gen_random_uuid() AS id)
       UPDATE transactions SET transfer_pair_id = (SELECT id FROM pair),
              transfer_pair_source = CASE WHEN id = $3 THEN 'mirror' ELSE 'manual' END
        WHERE id IN ($1, $2)`,
      [a, b, mirror ?? null],
    );
  const feeOf = (feeId: string, legId: string) =>
    ctx.dataSource.query('UPDATE transactions SET transfer_fee_of_id = $2 WHERE id = $1', [
      feeId,
      legId,
    ]);
  /** A sent and a received leg paired, and a fee booked off the sent one with a receipt on it. */
  async function transferWithFee(sent: number, received: number, fee: number, date: string) {
    const out = await rowOnStatement(sent, date);
    const into = await rowOnStatement(received, date);
    const feeRow = await rowOnStatement(fee, date);
    await pair(out.rowId, into.rowId);
    await feeOf(feeRow.rowId, out.rowId);
    const receiptId = await approvedOnto(feeRow.rowId, fee, date);
    return { out, into, feeId: feeRow.rowId, receiptId };
  }
  /** Runs `step` in a transaction of its own that holds `receiptId` locked, as an approve does. */
  const asApprove = (receiptId: string, step: (query: QueryFn) => Promise<void>) =>
    holding('SELECT id FROM receipts WHERE id = $1 FOR UPDATE', [receiptId], step);
  /** Runs `step` in a transaction of its own that first takes the lock `lockSql` asks for. */
  async function holding(lockSql: string, params: unknown[], step: (query: QueryFn) => Promise<void>) {
    const runner = ctx.dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    await runner.query(lockSql, params);
    const [{ pid }] = await runner.query('SELECT pg_backend_pid() AS pid');
    return {
      query: runner.query.bind(runner) as QueryFn,
      /**
       * Waits (up to 10 s) until `count` connections wait on this one: on its
       * locks, or on one that itself waits on its locks.
       */
      async waited(count = 1) {
        for (let tries = 0; tries < 100; tries += 1) {
          const [{ n }] = await ctx.dataSource.query(
            `SELECT count(*)::int AS n FROM pg_stat_activity a
              WHERE $1 = ANY(pg_blocking_pids(a.pid))
                 OR EXISTS (SELECT 1 FROM pg_stat_activity b
                             WHERE $1 = ANY(pg_blocking_pids(b.pid))
                               AND b.pid = ANY(pg_blocking_pids(a.pid)))`,
            [pid],
          );
          if (n >= count) return;
          await pause(100);
        }
      },
      async finish(errors: string[]) {
        try {
          await step(runner.query.bind(runner) as QueryFn);
          await runner.commitTransaction();
        } catch (error) {
          errors.push(`approve: ${(error as Error).message}`);
          await runner.rollbackTransaction();
        } finally {
          await runner.release();
        }
      },
    };
  }
  type QueryFn = (sql: string, params?: unknown[]) => Promise<unknown>;
  const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  beforeAll(async () => {
    ctx = await startContractApp(email, 'Member One');
    categoryId = (await call('get', '/categories?type=expense').expect(200)).body[0].id;
  });

  afterAll(async () => {
    if (ctx) {
      await deleteUserByEmail(ctx.dataSource, memberEmail).catch(() => undefined);
      await deleteUserByEmail(ctx.dataSource, email);
      await ctx.app.close();
    }
  });

  it('unlinking a transfer sends the receipt on its mirror leg back to Review', async () => {
    const a = await rowOnStatement(61, '2026-07-02');
    const mirror = await rowOnStatement(61.5, '2026-07-02');
    // Paired after the approve: a transfer leg takes no receipt.
    const receiptId = await approvedOnto(mirror.rowId, 61.5, '2026-07-02');
    await pair(a.rowId, mirror.rowId, mirror.rowId);

    await call('post', `/transactions/${a.rowId}/unlink-transfer`).expect(200);

    expect(await rowExists(mirror.rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('unlinking a transfer sends the receipt on its fee back to Review', async () => {
    const { out, feeId, receiptId } = await transferWithFee(72, 71, 1, '2026-07-12');

    await call('post', `/transactions/${out.rowId}/unlink-transfer`).expect(200);

    expect(await rowExists(feeId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('a statement read again sends the receipt on the fee off the other leg of its pair back to Review', async () => {
    const { into, feeId, receiptId } = await transferWithFee(63, 62, 1, '2026-07-03');

    await ctx.dataSource.transaction(manager =>
      clearRowsForReread(
        manager.getRepository(Transaction),
        into.statementId,
        ctx.owner.workspaceId,
        'replace',
      ),
    );

    expect(await rowExists(feeId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('an import undone sends the receipt on the fee off the other leg of its pair back to Review', async () => {
    const { into, feeId, receiptId } = await transferWithFee(74, 73, 1, '2026-07-14');
    const batch = {
      workspaceId: ctx.owner.workspaceId,
      target: 'files',
      createdRefs: [{ kind: 'statement', id: into.statementId }],
      updatedRefs: [],
    } as unknown as ImportBatch;

    await ctx.dataSource.transaction(manager =>
      removeImportBatch(manager, batch, ctx.owner.userId),
    );

    expect(await rowExists(feeId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('deleting the sent leg of a transfer sends the receipt on its fee back to Review', async () => {
    const { out, feeId, receiptId } = await transferWithFee(81, 80, 1, '2026-06-03');

    await call('delete', `/transactions/${out.rowId}`).expect(204);

    expect(await rowExists(feeId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('deleting the received leg of a transfer sends the receipt on the other leg’s fee back to Review', async () => {
    const { into, feeId, receiptId } = await transferWithFee(83, 82, 1.25, '2026-06-04');

    await call('delete', `/transactions/${into.rowId}`).expect(204);

    expect(await rowExists(feeId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('deleting a row sends the receipt on a fee booked off it back to Review when its pair is already gone', async () => {
    const leg = await rowOnStatement(85, '2026-06-05');
    const fee = await rowOnStatement(0.75, '2026-06-05');
    // Its partner went by a plain delete (a bank sync, a table converted again):
    // the trigger released the leg and left the fee booked off it.
    await feeOf(fee.rowId, leg.rowId);
    const receiptId = await approvedOnto(fee.rowId, 0.75, '2026-06-05');

    await call('delete', `/transactions/${leg.rowId}`).expect(204);

    expect(await rowExists(fee.rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('joining a loan payment back sends the receipt on its interest back to Review', async () => {
    const [{ currency }] = await ctx.dataSource.query(
      'SELECT currency FROM workspaces WHERE id = $1',
      [ctx.owner.workspaceId],
    );
    const loanId = (
      await call('post', '/wallets', {
        name: 'ACME Bank - Car loan',
        type: 'loan',
        currency,
        initialBalance: -12000,
      }).expect(201)
    ).body.id;
    await call('put', `/wallets/${loanId}/loan-terms`, {
      principal: 12000,
      startDate: '2026-01-15',
      termMonths: 12,
      paymentDay: 15,
      method: 'annuity',
      dayCount: '30/360',
      annualRate: 6,
    }).expect(200);
    const [first] = (await call('get', `/wallets/${loanId}/loan-schedule`).expect(200)).body.plan
      .rows;
    const repo = ctx.dataSource.getRepository(Transaction);
    const payment = await repo.save(
      repo.create({
        workspaceId: ctx.owner.workspaceId,
        walletId: loanId,
        counterpartyName: 'ACME Bank - Loan payment',
        paymentPurpose: 'Instalment',
        currency,
        transactionType: TransactionType.INCOME,
        isVerified: true,
        transactionDate: new Date(first.date),
        amount: first.payment,
        credit: first.payment,
        debit: null,
      }),
    );
    await call('post', `/wallets/${loanId}/loan-payments/${payment.id}/split`, {
      interest: 60,
    }).expect(200);
    const [{ id: interestId }] = await ctx.dataSource.query(
      'SELECT id FROM transactions WHERE loan_interest_of_id = $1',
      [payment.id],
    );
    const receiptId = await approvedOnto(interestId, 60, first.date, currency);

    await call('delete', `/wallets/${loanId}/loan-payments/${payment.id}/split`).expect(200);

    expect(await rowExists(interestId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('removing a bill payment paid in cash sends the receipt on its row back to Review', async () => {
    const bill = await call('post', '/payables', {
      vendor: 'ACME Store',
      amount: 42,
      currency: 'USD',
      payment: { inHand: true, paidOn: '2026-07-15' },
    }).expect(201);
    const [payment] = (await call('get', `/payables/${bill.body.id}/payments`).expect(200)).body;
    const rowId = payment.transactionId as string;
    const receiptId = await approvedOnto(rowId, 42, '2026-07-15');

    await call('delete', `/payables/${bill.body.id}/payments/${payment.id}`).expect(200);

    expect(await rowExists(rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it("Approve with no row picked leaves another member's private row alone and books nothing beside it", async () => {
    const other = await registerAccount(ctx.app, memberEmail, 'Member Two');
    const [{ id: memberId }] = await ctx.dataSource.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'member')
       RETURNING id`,
      [ctx.owner.workspaceId, other.userId],
    );
    const { rowId } = await rowOnStatement(64, '2026-07-04');
    await ctx.dataSource.query(
      'UPDATE transactions SET is_private = true, owner_member_id = $2 WHERE id = $1',
      [rowId, memberId],
    );
    const one = await receipt(64, '2026-07-04');
    const bulk = await receipt(64, '2026-07-04');

    // The row could be the purchase: a new expense would count it twice.
    const refused = await call('post', `/receipts/${one}/approve`, {}).expect(409);
    const result = await call('post', '/receipts/bulk-approve', { receiptIds: [bulk] }).expect(201);

    expect(JSON.stringify(refused.body)).toContain('RECEIPT_SUGGESTION_UNAVAILABLE');
    expect(JSON.stringify(refused.body)).not.toContain(rowId);
    expect(result.body).toMatchObject({ approved: 0, failed: 1 });
    for (const id of [one, bulk]) {
      expect(await receiptOf(id)).toEqual({ transaction_id: null, status: 'reviewed' });
    }
    // Booking it as new stays the member's choice.
    await call('post', `/receipts/${one}/approve`, { transactionId: null }).expect(201);
    expect((await receiptOf(one)).transaction_id).not.toBe(rowId);
  });

  it('a second Approve aiming at the row another approve is attaching to is refused, not attached', async () => {
    const { rowId } = await rowOnStatement(65, '2026-07-05');
    const first = await receipt(65, '2026-07-05');
    const second = await receipt(65, '2026-07-05');
    // The first approve, mid-way: its receipt and the row locked, the receipt attached.
    const approving = await asApprove(first, async query => {
      await query(`UPDATE receipts SET status = 'approved', transaction_id = $2 WHERE id = $1`, [
        first,
        rowId,
      ]);
    });
    await approving.query('SELECT id FROM transactions WHERE id = $1 FOR UPDATE', [rowId]);
    const errors: string[] = [];
    const secondApprove = call('post', `/receipts/${second}/approve`, {}).then(res => res);
    await approving.waited();
    await approving.finish(errors);
    const res = await secondApprove;

    expect(errors).toEqual([]);
    expect(res.status).toBe(409);
    expect(await receiptOf(first)).toEqual({ transaction_id: rowId, status: 'approved' });
    expect((await receiptOf(second)).transaction_id).toBeNull();
  });

  it('a statement deleted for good while one of its rows is being approved sends that receipt back to Review', async () => {
    const { rowId, statementId } = await rowOnStatement(66, '2026-07-06');
    const receiptId = await receipt(66, '2026-07-06');
    const approving = await asApprove(receiptId, async query => {
      await query(
        `UPDATE receipts SET status = 'approved', transaction_id = $2, created_transaction = false
          WHERE id = $1`,
        [receiptId, rowId],
      );
    });
    await approving.query('UPDATE transactions SET is_verified = true WHERE id = $1', [rowId]);
    const errors: string[] = [];
    const deleting = call('delete', `/statements/${statementId}?permanent=true`).then(res => res);
    await approving.waited();
    await approving.finish(errors);
    const res = await deleting;

    expect(errors).toEqual([]);
    expect(res.status).toBe(204);
    expect(await rowExists(rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('deleting a row while the receipt suggesting it is approved waits, with no deadlock', async () => {
    const { rowId } = await rowOnStatement(67, '2026-07-07');
    const receiptId = await receipt(67, '2026-07-07', {
      metadata: { transactionMatch: { transactionIds: [rowId] } },
    });
    const approving = await asApprove(receiptId, async query => {
      await query('UPDATE transactions SET is_verified = true WHERE id = $1', [rowId]);
      await query(`UPDATE receipts SET status = 'approved', transaction_id = $2 WHERE id = $1`, [
        receiptId,
        rowId,
      ]);
    });
    const errors: string[] = [];
    const deleting = call('delete', `/transactions/${rowId}`).then(res => res);
    await approving.waited();
    await approving.finish(errors);
    const res = await deleting;

    expect(errors).toEqual([]);
    expect(res.status).toBe(204);
    expect(await rowExists(rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  /** A pair with a fee booked off its sent leg, and an approve holding a fresh receipt and the fee. */
  async function feeBeingApproved(sent: number, fee: number, date: string, paired = true) {
    const out = await rowOnStatement(sent, date);
    const into = await rowOnStatement(sent - fee, date);
    const feeRow = await rowOnStatement(fee, date);
    if (paired) await pair(out.rowId, into.rowId);
    await feeOf(feeRow.rowId, out.rowId);
    const receiptId = await receipt(fee, date);
    const approving = await asApprove(receiptId, async query => {
      await query(
        `UPDATE receipts SET status = 'approved', transaction_id = $2, created_transaction = false
          WHERE id = $1`,
        [receiptId, feeRow.rowId],
      );
    });
    await approving.query('SELECT id FROM transactions WHERE id = $1 FOR UPDATE', [feeRow.rowId]);
    return { out, into, feeId: feeRow.rowId, receiptId, approving };
  }

  for (const leg of ['sent', 'received'] as const) {
    it(`deleting the ${leg} leg while a receipt is being approved onto the pair's fee sends it back to Review`, async () => {
      const day = leg === 'sent' ? '2026-05-03' : '2026-05-13';
      const { out, into, feeId, receiptId, approving } = await feeBeingApproved(
        leg === 'sent' ? 91 : 111,
        leg === 'sent' ? 1 : 1.5,
        day,
      );
      const errors: string[] = [];
      const deleting = call('delete', `/transactions/${leg === 'sent' ? out.rowId : into.rowId}`).then(
        res => res,
      );
      await approving.waited();
      await approving.finish(errors);
      const res = await deleting;

      expect(errors).toEqual([]);
      expect(res.status).toBe(204);
      expect(await rowExists(feeId)).toBe(false);
      expect(await receiptOf(receiptId)).toEqual(backInReview);
    });
  }

  it('deleting a row while a receipt is being approved onto a fee booked off it sends it back to Review', async () => {
    const { out, feeId, receiptId, approving } = await feeBeingApproved(97, 1, '2026-05-06', false);
    const errors: string[] = [];
    const deleting = call('delete', `/transactions/${out.rowId}`).then(res => res);
    await approving.waited();
    await approving.finish(errors);
    const res = await deleting;

    expect(errors).toEqual([]);
    expect(res.status).toBe(204);
    expect(await rowExists(feeId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('unlinking a transfer while a receipt is being approved onto its fee sends it back to Review', async () => {
    const { out, feeId, receiptId, approving } = await feeBeingApproved(93, 1, '2026-05-04');
    const errors: string[] = [];
    const unlinking = call('post', `/transactions/${out.rowId}/unlink-transfer`).then(res => res);
    await approving.waited();
    await approving.finish(errors);
    const res = await unlinking;

    expect(errors).toEqual([]);
    expect(res.status).toBe(200);
    expect(await rowExists(feeId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('a statement deleted for good while the receipt suggesting its row is approved waits, with no deadlock', async () => {
    const { rowId, statementId } = await rowOnStatement(68, '2026-07-08');
    const receiptId = await receipt(68, '2026-07-08', {
      metadata: { transactionMatch: { transactionIds: [rowId] } },
    });
    // The approve holds the receipt; the row lock comes after the delete has started.
    const approving = await asApprove(receiptId, async query => {
      await query('SELECT id FROM transactions WHERE id = $1 FOR UPDATE', [rowId]);
      await query(`UPDATE receipts SET status = 'approved', transaction_id = $2 WHERE id = $1`, [
        receiptId,
        rowId,
      ]);
    });
    const errors: string[] = [];
    const deleting = call('delete', `/statements/${statementId}?permanent=true`).then(res => res);
    await approving.waited();
    await approving.finish(errors);
    const res = await deleting;

    expect(errors).toEqual([]);
    expect(res.status).toBe(204);
    expect(await rowExists(rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });

  it('a bank sync refreshing one pending row and removing another waits for an approve, with no deadlock', async () => {
    const kept = await rowOnStatement(48, '2026-12-05');
    const removed = await rowOnStatement(49, '2026-11-01');
    for (const [rowId, key] of [
      [kept.rowId, 'ACT-Z:AUTH-X'],
      [removed.rowId, 'ACT-Z:AUTH-Y'],
    ]) {
      await ctx.dataSource.query(
        'UPDATE transactions SET is_pending = true, document_number = $2 WHERE id = $1',
        [rowId, key],
      );
    }
    // Suggested the row the sync removes, approved onto the one it refreshes.
    const receiptId = await receipt(49, '2026-11-01', {
      metadata: { transactionMatch: { transactionIds: [removed.rowId] } },
    });
    const approving = await asApprove(receiptId, async query => {
      await query('SELECT id FROM transactions WHERE id = $1 FOR UPDATE', [kept.rowId]);
      await query(`UPDATE receipts SET status = 'approved', transaction_id = $2 WHERE id = $1`, [
        receiptId,
        kept.rowId,
      ]);
    });
    const account = { id: 'ACT-Z', name: 'Checking', org: 'Demo Bank', currency: 'USD' };
    const errors: string[] = [];
    const syncing = ctx.app
      .get(BankSyncPendingService)
      .settle(
        ctx.owner.workspaceId,
        account as BankSyncAccountSetting,
        [
          {
            id: 'AUTH-X',
            posted: new Date('2026-12-05T00:00:00Z'),
            amount: -48.5,
            description: vendor,
            pending: true,
          } as never,
        ],
        'USD',
        new Date('2026-12-07T12:00:00Z'),
      )
      .catch((error: Error) => errors.push(`sync: ${error.message}`));
    await approving.waited();
    await approving.finish(errors);
    await syncing;

    expect(errors).toEqual([]);
    expect(await rowExists(removed.rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual({ transaction_id: kept.rowId, status: 'approved' });
  });

  it('Approve with no row picked, when the row it matched is deleted meanwhile, says so and leaves the receipt in Review', async () => {
    const { rowId } = await rowOnStatement(69, '2026-07-09');
    const receiptId = await receipt(69, '2026-07-09');
    // A delete holding the row the approve is about to attach to.
    const runner = ctx.dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    await runner.query('SELECT id FROM transactions WHERE id = $1 FOR UPDATE', [rowId]);
    const [{ pid }] = await runner.query('SELECT pg_backend_pid() AS pid');
    const approve = call('post', `/receipts/${receiptId}/approve`, {}).then(res => res);
    for (let tries = 0; tries < 100; tries += 1) {
      const [blocked] = await ctx.dataSource.query(
        'SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))',
        [pid],
      );
      if (blocked) break;
      await pause(100);
    }
    await runner.query('DELETE FROM transactions WHERE id = $1', [rowId]);
    await runner.commitTransaction();
    await runner.release();
    const res = await approve;

    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).toContain('RECEIPT_MATCH_REMOVED');
    expect(await receiptOf(receiptId)).toEqual({ transaction_id: null, status: 'reviewed' });
    // Approving again works the match out anew: nothing fits now, so it books the expense.
    await call('post', `/receipts/${receiptId}/approve`, {}).expect(201);
    const after = await receiptOf(receiptId);
    expect(after.status).toBe('approved');
    expect(after.transaction_id).not.toBeNull();
    expect(after.transaction_id).not.toBe(rowId);
  });

  it('Approve with no row picked, when the stored match names a row that no longer exists, attaches to the row that fits now', async () => {
    const ghost = '00000000-0000-4000-8000-000000000001';
    const { rowId } = await rowOnStatement(72, '2026-08-01');
    const receiptId = await receipt(72, '2026-08-01', {
      metadata: {
        transactionMatch: {
          kind: 'single',
          transactionIds: [ghost],
          confidence: 0.9,
          computedAt: '2026-01-01T00:00:00Z',
        },
      },
    });

    const res = await call('post', `/receipts/${receiptId}/approve`, {}).expect(201);

    expect(res.body).toMatchObject({ attached: true });
    expect(await receiptOf(receiptId)).toEqual({ transaction_id: rowId, status: 'approved' });
  });

  it('unsplitting while a part with a receipt is deleted queues, with no deadlock', async () => {
    const date = '2026-08-02';
    const { rowId } = await rowOnStatement(100, date);
    const split = await call('post', `/transactions/${rowId}/split`, {
      parts: [{ amount: 60 }, { amount: 40 }],
    }).expect(200);
    const parts = split.body as Array<{ id: string; splitIndex: number }>;
    const survivor = parts.find(part => part.splitIndex === 0)?.id as string;
    const part = parts.find(part => part.splitIndex === 1)?.id as string;
    // A receipt left on a part: an approve no longer attaches one to a part.
    const receiptId = await receipt(40, date, { status: 'approved' });
    await ctx.dataSource.query('UPDATE receipts SET transaction_id = $2 WHERE id = $1', [
      receiptId,
      part,
    ]);
    // A copy of the part, held: unsplit repoints it, so both requests are in flight together.
    const copy = (await rowOnStatement(41, date)).rowId;
    await ctx.dataSource.query(
      'UPDATE transactions SET is_duplicate = true, duplicate_of_id = $2 WHERE id = $1',
      [copy, part],
    );
    const holder = await holding('SELECT id FROM transactions WHERE id = $1 FOR UPDATE', [copy], async () => {});
    const unsplit = call('post', `/transactions/${survivor}/unsplit`).then(res => res);
    await holder.waited(1);
    const removal = call('delete', `/transactions/${part}`).then(res => res);
    await holder.waited(2);
    const errors: string[] = [];
    await holder.finish(errors);
    const [unsplitRes, deleteRes] = await Promise.all([unsplit, removal]);

    expect(errors).toEqual([]);
    expect(unsplitRes.status).toBeLessThan(300);
    expect([204, 404]).toContain(deleteRes.status);
    expect(await receiptOf(receiptId)).toEqual({ transaction_id: survivor, status: 'approved' });
  });

  it("Review's approve of a scan row, while the bank row its receipt matched is deleted, queues with no deadlock", async () => {
    const date = '2026-08-03';
    const bank = await rowOnStatement(73, date);
    const scan = await rowOnStatement(73.5, date);
    const receiptId = await receipt(73, date, {
      metadata: { transactionMatch: { kind: 'single', transactionIds: [bank.rowId], confidence: 0.9 } },
    });
    const [stored] = await ctx.dataSource.query('SELECT id, metadata FROM receipts WHERE id = $1', [
      receiptId,
    ]);
    // Holds the scan's row so both requests are in flight together.
    const holder = await holding('SELECT id FROM transactions WHERE id = $1 FOR UPDATE', [scan.rowId], async () => {});
    const closing = approveScanReceipt(
      ctx.dataSource.manager,
      ctx.owner.workspaceId,
      stored,
      scan.rowId,
    ).then(
      () => 'ok',
      (error: Error) => error.message,
    );
    await holder.waited(1);
    const removal = call('delete', `/transactions/${bank.rowId}`).then(res => res);
    await holder.waited(2);
    const errors: string[] = [];
    await holder.finish(errors);
    const [closed, deleted] = await Promise.all([closing, removal]);

    expect(errors).toEqual([]);
    expect(closed).toBe('ok');
    expect(deleted.status).toBe(204);
    expect(await rowExists(bank.rowId)).toBe(false);
    expect(await receiptOf(receiptId)).toEqual(backInReview);
  });
});
