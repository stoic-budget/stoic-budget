/**
 * Integration test — a receipt back from the trash (#649, step 2).
 *
 * Restore clears the trash mark, puts the scan's statement back, and undoes the
 * audit events of the expense the delete took, through the real audit service on
 * real Postgres. The receipt always comes back; an expense that cannot is named.
 */
import { randomUUID } from 'node:crypto';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  BankName,
  Category,
  CategoryType,
  FileType,
  Receipt,
  ReceiptSource,
  ReceiptStatus,
  Statement,
  StatementStatus,
  TaxReturn,
  TaxReturnStatus,
  Transaction,
  TransactionType,
  User,
  Workspace,
} from '../../src/entities';
import { AuditService } from '../../src/modules/audit/audit.service';
import { AuditDescriptionService } from '../../src/modules/audit/description/audit-description.service';
import { RollbackService } from '../../src/modules/audit/rollback/rollback.service';
import { ReceiptsService } from '../../src/modules/receipts/receipts.service';
import { ReceiptProcessorService } from '../../src/modules/receipts/services/receipt-processor.service';
import { ReceiptRestoreService } from '../../src/modules/receipts/services/receipt-restore.service';
import { ReceiptTrashListService } from '../../src/modules/receipts/services/receipt-trash-list.service';
import { TransactionDeleteService } from '../../src/modules/transactions/services/transaction-delete.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_receipt_restore_${process.pid}`;

function scratchUrl(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

async function onServer(sql: string): Promise<void> {
  const admin = new Client({ connectionString: scratchUrl('postgres') });
  await admin.connect();
  await admin.query(sql);
  await admin.end();
}

const ENTITIES = Object.values(entityIndex).filter(
  (value): value is Function => typeof value === 'function',
);

/** Loaded through Vite: TypeORM's glob loader would bypass the test transform. */
function loadMigrations(): Function[] {
  const modules = import.meta.glob<Record<string, unknown>>('../../src/migrations/*.ts', {
    eager: true,
  });
  return Object.keys(modules)
    .sort()
    .flatMap(file =>
      Object.values(modules[file]).filter(
        (value): value is Function => typeof value === 'function',
      ),
    );
}

const AMOUNT = 25;
const DAY = '2026-11-10';

describe('restoring a receipt from the trash (real Postgres)', () => {
  const emitter = { emit: vi.fn(), emitAsync: vi.fn(async () => [] as unknown[]) };
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let receiptRepo: Repository<Receipt>;
  let receipts: ReceiptsService;
  let restorer: ReceiptRestoreService;
  let trashList: ReceiptTrashListService;
  let audit: AuditService;
  let txDelete: TransactionDeleteService;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let userId: string;
  let categoryId: string;
  let jurisdictionId: string;

  const receipt = async (fields: Partial<Receipt> = {}) =>
    (
      await receiptRepo.save(
        receiptRepo.create({
          userId,
          workspaceId,
          source: ReceiptSource.IMAP,
          subject: 'Your ACME Store receipt',
          sender: 'shop@example.com',
          receivedAt: new Date(DAY),
          status: ReceiptStatus.PARSED,
          parsedData: {
            date: DAY,
            amount: AMOUNT,
            currency: 'EUR',
            vendor: 'ACME Store',
            categoryId,
            transactionType: 'expense',
          },
          ...fields,
        }),
      )
    ).id;

  /** A receipt approved into an expense of its own, then deleted. */
  const trashedWithExpense = async (amount = AMOUNT) => {
    const id = await receipt({
      parsedData: {
        date: DAY,
        amount,
        currency: 'EUR',
        vendor: 'ACME Store',
        categoryId,
        transactionType: 'expense',
      },
    });
    const approved = await receipts.approve(id, workspaceId, userId, { attachTo: null });
    const expenseId = approved?.transaction.id as string;
    await receipts.delete(id, workspaceId, userId);
    return { id, expenseId };
  };

  const live = (id: string) => receiptRepo.findOneBy({ id });
  const stored = (id: string) => receiptRepo.findOneOrFail({ where: { id }, withDeleted: true });

  beforeAll(async () => {
    await onServer(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await onServer(`CREATE DATABASE ${SCRATCH_DB}`);
    dataSource = new DataSource({
      type: 'postgres',
      url: scratchUrl(SCRATCH_DB),
      entities: ENTITIES,
      migrations: loadMigrations(),
      synchronize: false,
      logging: false,
    });
    await dataSource.initialize();
    await dataSource.runMigrations();

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReceiptsService,
        TransactionDeleteService,
        WorkspaceCurrencyService,
        ReceiptRestoreService,
        ReceiptTrashListService,
        AuditService,
        RollbackService,
        AuditDescriptionService,
        { provide: ReceiptProcessorService, useValue: {} },
        { provide: EventEmitter2, useValue: emitter },
        { provide: CACHE_MANAGER, useValue: { get: vi.fn(), set: vi.fn(), del: vi.fn() } },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    receipts = moduleRef.get(ReceiptsService);
    restorer = moduleRef.get(ReceiptRestoreService);
    trashList = moduleRef.get(ReceiptTrashListService);
    audit = moduleRef.get(AuditService);
    txDelete = moduleRef.get(TransactionDeleteService);
    txRepo = dataSource.getRepository(Transaction);
    receiptRepo = dataSource.getRepository(Receipt);

    const workspaces = dataSource.getRepository(Workspace);
    workspaceId = (await workspaces.save({ name: 'Receipts WS', currency: 'EUR' })).id;
    otherWorkspaceId = (await workspaces.save({ name: 'Other WS', currency: 'EUR' })).id;
    userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `member-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
    categoryId = (
      await dataSource.getRepository(Category).save({
        workspaceId,
        userId,
        name: 'Groceries',
        type: CategoryType.EXPENSE,
      })
    ).id;
    const [jurisdiction] = await dataSource.query('SELECT id FROM tax_jurisdictions LIMIT 1');
    jurisdictionId = jurisdiction.id;
  });

  afterAll(async () => {
    await dataSource?.destroy();
    await onServer(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
  });

  it('brings the expense back as it was and points the receipt at it again', async () => {
    const { id, expenseId } = await trashedWithExpense();
    expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();
    expect((await stored(id)).transactionId).toBeNull();

    const result = await restorer.restore(id, workspaceId, userId);

    expect(result).toMatchObject({ id, transactionId: expenseId, statementRestored: false });
    expect(result.expenses).toEqual([
      expect.objectContaining({ transactionId: expenseId, status: 'restored' }),
    ]);
    const back = await txRepo.findOneByOrFail({ id: expenseId });
    expect(Number(back.amount)).toBe(AMOUNT);
    expect(back.categoryId).toBe(categoryId);
    expect(String(back.transactionDate).slice(0, 10)).toBe(DAY);
    const restored = await live(id);
    expect(restored?.deletedAt).toBeNull();
    expect(restored?.trashedExpenseAuditIds).toBeNull();
    expect(restored?.transactionId).toBe(expenseId);
    expect(restored?.createdTransaction).toBe(true);
    const trail = await dataSource.query(
      `SELECT meta FROM audit_events WHERE entity_id = $1 AND action = 'rollback' AND entity_type = 'receipt'`,
      [id],
    );
    expect(trail).toHaveLength(1);
  });

  it('brings the receipt back without the expense when its history entry has expired', async () => {
    const { id, expenseId } = await trashedWithExpense();
    await dataSource.query(`DELETE FROM audit_events WHERE entity_id = $1`, [expenseId]);

    const result = await restorer.restore(id, workspaceId, userId);

    expect(result.expenses).toEqual([
      expect.objectContaining({
        transactionId: null,
        status: 'not_restored',
        reason: 'RECEIPT_EXPENSE_EXPIRED',
      }),
    ]);
    expect(result.transactionId).toBeNull();
    expect((await live(id))?.deletedAt).toBeNull();
    expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();
  });

  it('refuses the expense, not the receipt, when the undo cannot put it back', async () => {
    const { id, expenseId } = await trashedWithExpense();
    await dataSource.query(`DELETE FROM categories WHERE id = $1`, [categoryId]);
    try {
      const result = await restorer.restore(id, workspaceId, userId);

      expect(result.expenses).toEqual([
        expect.objectContaining({
          transactionId: expenseId,
          status: 'not_restored',
          reason: 'RECEIPT_EXPENSE_UNDO_REFUSED',
        }),
      ]);
      expect((await live(id))?.deletedAt).toBeNull();
      expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();
    } finally {
      categoryId = (
        await dataSource.getRepository(Category).save({
          workspaceId,
          userId,
          name: `Groceries ${randomUUID().slice(0, 6)}`,
          type: CategoryType.EXPENSE,
        })
      ).id;
    }
  });

  it('does not put an expense into a period that is filed', async () => {
    const { id, expenseId } = await trashedWithExpense();
    await dataSource.getRepository(TaxReturn).save({
      workspaceId,
      jurisdictionId,
      periodStart: '2026-10-01',
      periodEnd: '2026-12-31',
      status: TaxReturnStatus.FILED,
      outputTax: 0,
      inputTax: 0,
      netPayable: 0,
      currency: 'EUR',
      filedAt: new Date(),
      snapshot: [],
    });
    try {
      const result = await restorer.restore(id, workspaceId, userId);

      expect(result.expenses).toEqual([
        expect.objectContaining({
          transactionId: expenseId,
          status: 'not_restored',
          reason: 'RECEIPT_EXPENSE_PERIOD_FILED',
        }),
      ]);
      expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();
      expect((await live(id))?.deletedAt).toBeNull();
    } finally {
      await dataSource.query(`DELETE FROM tax_returns WHERE workspace_id = $1`, [workspaceId]);
    }
  });

  it('waits for a return being filed at the same moment, then sees the period filed', async () => {
    const { id, expenseId } = await trashedWithExpense();
    // A filing holds the workspace's filing lock until it commits (assertFilable).
    const filing = dataSource.createQueryRunner();
    await filing.connect();
    await filing.startTransaction();
    await filing.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`tax-returns:${workspaceId}`]);
    try {
      let settled = false;
      const restoring = restorer.restore(id, workspaceId, userId).finally(() => {
        settled = true;
      });
      await new Promise(resolve => setTimeout(resolve, 1500));
      expect(settled).toBe(false);
      await filing.manager.getRepository(TaxReturn).save({
        workspaceId,
        jurisdictionId,
        periodStart: '2026-10-01',
        periodEnd: '2026-12-31',
        status: TaxReturnStatus.FILED,
        outputTax: 0,
        inputTax: 0,
        netPayable: 0,
        currency: 'EUR',
        filedAt: new Date(),
        snapshot: [],
      });
      await filing.commitTransaction();

      const result = await restoring;

      expect(result.expenses).toEqual([
        expect.objectContaining({ transactionId: expenseId, reason: 'RECEIPT_EXPENSE_PERIOD_FILED' }),
      ]);
      expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();
    } finally {
      if (filing.isTransactionActive) await filing.rollbackTransaction();
      await filing.release();
      await dataSource.query(`DELETE FROM tax_returns WHERE workspace_id = $1`, [workspaceId]);
    }
  });

  const filedReturn = (workspace: string) =>
    dataSource.getRepository(TaxReturn).save({
      workspaceId: workspace,
      jurisdictionId,
      periodStart: '2025-01-01',
      periodEnd: '2025-12-31',
      status: TaxReturnStatus.FILED,
      outputTax: 0,
      inputTax: 0,
      netPayable: 0,
      currency: 'EUR',
      filedAt: new Date(),
      snapshot: [],
    });

  it('keeps the expense out when a mirror leg that comes back with it is dated in a filed period', async () => {
    const { id, expenseId } = await trashedWithExpense();
    // The delete event of a transfer leg carries its mirror leg's snapshot (meta.links.mirrors).
    await dataSource.query(
      `UPDATE audit_events SET meta = jsonb_set(meta, '{links,mirrors}', $2::jsonb)
        WHERE workspace_id = $1 AND entity_id = $3 AND action = 'delete'`,
      [workspaceId, JSON.stringify([{ transactionDate: '2025-12-31' }]), expenseId],
    );
    await filedReturn(workspaceId);
    try {
      const result = await restorer.restore(id, workspaceId, userId);

      expect(result.expenses).toEqual([
        expect.objectContaining({ transactionId: expenseId, reason: 'RECEIPT_EXPENSE_PERIOD_FILED' }),
      ]);
      expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();
    } finally {
      await dataSource.query(`DELETE FROM tax_returns WHERE workspace_id = $1`, [workspaceId]);
    }
  });

  it('answers what really happened when the rollback entry cannot be written: the row is not back', async () => {
    const { id, expenseId } = await trashedWithExpense();
    await dataSource.query(
      `CREATE OR REPLACE FUNCTION zz_no_rollback_fn() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'injected'; END $$ LANGUAGE plpgsql`,
    );
    await dataSource.query(
      `CREATE TRIGGER zz_no_rollback BEFORE INSERT ON audit_events FOR EACH ROW WHEN (NEW.action = 'rollback') EXECUTE FUNCTION zz_no_rollback_fn()`,
    );
    try {
      const result = await restorer.restore(id, workspaceId, userId);

      expect(result.expenses).toEqual([
        expect.objectContaining({
          transactionId: expenseId,
          status: 'not_restored',
          reason: 'RECEIPT_EXPENSE_UNDO_REFUSED',
        }),
      ]);
      // All or nothing: the failed entry took the undo with it.
      expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();
    } finally {
      await dataSource.query(`DROP TRIGGER zz_no_rollback ON audit_events`);
      await dataSource.query(`DROP FUNCTION zz_no_rollback_fn()`);
    }
  });

  it('keeps the answer "restored" when only the announcement after the commit fails', async () => {
    const { id, expenseId } = await trashedWithExpense();
    emitter.emitAsync.mockRejectedValueOnce(new Error('listener failed'));

    const result = await restorer.restore(id, workspaceId, userId);

    expect(result.expenses).toEqual([
      expect.objectContaining({ transactionId: expenseId, status: 'restored' }),
    ]);
    expect(await txRepo.findOneBy({ id: expenseId })).not.toBeNull();
  });

  it('does not link the receipt to a row another live receipt already points at', async () => {
    const { id, expenseId } = await trashedWithExpense();
    const other = await receipt({ transactionId: null });
    // The other receipt takes the row between its undo and the receipt's link.
    emitter.emitAsync.mockImplementationOnce(async () => {
      await receiptRepo.update({ id: other }, { transactionId: expenseId });
      return [];
    });
    const result = await restorer.restore(id, workspaceId, userId);

    expect(result.expenses[0]).toMatchObject({ status: 'restored' });
    expect(result.transactionId).toBeNull();
    expect((await live(id))?.transactionId).toBeNull();
    expect((await live(other))?.transactionId).toBe(expenseId);
  });

  it('does not keep its bank row when another receipt was attached to it meanwhile (#1957)', async () => {
    const bankRow = await txRepo.save(
      txRepo.create({
        workspaceId,
        transactionDate: new Date(`${DAY}T00:00:00`),
        counterpartyName: 'ACME Store',
        paymentPurpose: 'ACME Store',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        amount: AMOUNT,
        debit: AMOUNT,
        credit: null,
      }),
    );
    const first = await receipt();
    await receipts.approve(first, workspaceId, userId, { attachTo: bankRow.id });
    await receipts.delete(first, workspaceId, userId);
    const second = await receipt();
    await receipts.approve(second, workspaceId, userId, { attachTo: bankRow.id });

    const result = await restorer.restore(first, workspaceId, userId);

    expect(result.transactionId).toBeNull();
    expect((await live(first))?.transactionId).toBeNull();
    expect((await live(second))?.transactionId).toBe(bankRow.id);
    expect(await receiptRepo.countBy({ transactionId: bankRow.id })).toBe(1);
  });

  it('comes back attached to its bank row when nobody took it meanwhile (#1957)', async () => {
    const bankRow = await txRepo.save(
      txRepo.create({
        workspaceId,
        transactionDate: new Date(`${DAY}T00:00:00`),
        counterpartyName: 'ACME Store',
        paymentPurpose: 'ACME Store',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        amount: AMOUNT,
        debit: AMOUNT,
        credit: null,
      }),
    );
    const id = await receipt();
    await receipts.approve(id, workspaceId, userId, { attachTo: bankRow.id });
    await receipts.delete(id, workspaceId, userId);

    const result = await restorer.restore(id, workspaceId, userId);

    expect(result.transactionId).toBe(bankRow.id);
    expect((await live(id))?.transactionId).toBe(bankRow.id);
  });

  it('comes back unlinked when its bank row is deleted while it is being restored (#1957)', async () => {
    const bankRow = await txRepo.save(
      txRepo.create({
        workspaceId,
        transactionDate: new Date(`${DAY}T00:00:00`),
        counterpartyName: 'ACME Store',
        paymentPurpose: 'ACME Store',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        amount: AMOUNT,
        debit: AMOUNT,
        credit: null,
      }),
    );
    const id = await receipt();
    await receipts.approve(id, workspaceId, userId, { attachTo: bankRow.id });
    await receipts.delete(id, workspaceId, userId);
    const freeLink = (restorer as any).freeLink.bind(restorer);
    const spy = vi.spyOn(restorer as any, 'freeLink').mockImplementationOnce(async (...args: any[]) => {
      const link = await freeLink(...args);
      await txRepo.delete({ id: bankRow.id });
      return link;
    });

    const result = await restorer.restore(id, workspaceId, userId);
    spy.mockRestore();

    expect(result.transactionId).toBeNull();
    expect((await live(id))?.transactionId).toBeNull();
  });

  describe('the receipt stays in the trash until the restore is done', () => {
    const claimAgo = (id: string, interval: string) =>
      dataSource.query(`UPDATE receipts SET restoring_at = now() - $2::interval WHERE id = $1`, [
        id,
        interval,
      ]);

    it('refuses a second restore, a delete and a purge while a fresh claim stands', async () => {
      const { id } = await trashedWithExpense();
      await claimAgo(id, '1 minute');

      await expect(restorer.restore(id, workspaceId, userId)).rejects.toMatchObject({
        status: 409,
        response: { code: 'RECEIPT_RESTORE_IN_PROGRESS' },
      });
      await expect(receipts.delete(id, workspaceId, userId)).rejects.toMatchObject({
        status: 409,
        response: { code: 'RECEIPT_RESTORE_IN_PROGRESS' },
      });
      const stored_ = await stored(id);
      expect(stored_.deletedAt).not.toBeNull();
      expect(stored_.trashedExpenseAuditIds).toHaveLength(1);
    });

    it('takes a stale claim (a restore that died) over, and finishes: live, linked, expense back', async () => {
      const { id, expenseId } = await trashedWithExpense();
      await claimAgo(id, '11 minutes');

      const result = await restorer.restore(id, workspaceId, userId);

      expect(result.expenses).toEqual([
        expect.objectContaining({ transactionId: expenseId, status: 'restored' }),
      ]);
      const back = await stored(id);
      expect(back.deletedAt).toBeNull();
      expect(back.restoringAt).toBeNull();
      expect(back.trashedExpenseAuditIds).toBeNull();
      expect(back.transactionId).toBe(expenseId);
    });

    it('finishes after a crash that came after the expense was undone: already back, still linked', async () => {
      const { id, expenseId } = await trashedWithExpense();
      // The dead restore had undone the expense and died before it freed the receipt.
      const [{ id: eventId }] = await dataSource.query(
        `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'delete'`,
        [expenseId],
      );
      await audit.rollback(eventId, userId, workspaceId);
      await claimAgo(id, '11 minutes');
      expect((await stored(id)).trashedExpenseAuditIds).toHaveLength(1);

      const result = await restorer.restore(id, workspaceId, userId);

      expect(result.expenses).toEqual([
        expect.objectContaining({ transactionId: expenseId, status: 'already_back' }),
      ]);
      const back = await stored(id);
      expect(back.deletedAt).toBeNull();
      expect(back.transactionId).toBe(expenseId);
    });

    it('stays in the trash with its ids when a step fails, keeps the expenses already back, and can be retried', async () => {
      const { id, expenseId } = await trashedWithExpense();
      const failing = vi
        .spyOn(audit, 'findEventsByEntity')
        .mockRejectedValueOnce(new Error('database went away'));

      await expect(restorer.restore(id, workspaceId, userId)).rejects.toThrow('database went away');
      failing.mockRestore();

      const failed = await stored(id);
      expect(failed.deletedAt).not.toBeNull();
      expect(failed.restoringAt).toBeNull();
      expect(failed.trashedExpenseAuditIds).toHaveLength(1);
      // The expense that did come back is a live row; the failure is on the trail.
      expect(await txRepo.findOneBy({ id: expenseId })).not.toBeNull();
      const [{ meta }] = await dataSource.query(
        `SELECT meta FROM audit_events WHERE entity_id = $1 AND entity_type = 'receipt' AND action = 'rollback'`,
        [id],
      );
      expect(meta).toMatchObject({ source: 'trash_restore_failed' });

      const retried = await restorer.restore(id, workspaceId, userId);

      expect(retried.expenses).toEqual([
        expect.objectContaining({ transactionId: expenseId, status: 'already_back' }),
      ]);
      const back = await stored(id);
      expect(back.deletedAt).toBeNull();
      expect(back.transactionId).toBe(expenseId);
    });
  });

  it('does not put an expense back when its history entry has no date to check against filed periods', async () => {
    const { id, expenseId } = await trashedWithExpense();
    await dataSource.query(
      `UPDATE audit_events SET diff = jsonb_set(diff, '{before}', (diff -> 'before') - 'transactionDate')
        WHERE workspace_id = $1 AND entity_id = $2 AND action = 'delete'`,
      [workspaceId, expenseId],
    );

    const result = await restorer.restore(id, workspaceId, userId);

    expect(result.expenses).toEqual([
      expect.objectContaining({ transactionId: expenseId, reason: 'RECEIPT_EXPENSE_UNDO_REFUSED' }),
    ]);
    expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();
    expect((await live(id))?.deletedAt).toBeNull();
  });

  it('counts an expense undone from the activity log meanwhile as already back', async () => {
    const { id, expenseId } = await trashedWithExpense();
    const [event] = await dataSource.query(
      `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'delete'`,
      [expenseId],
    );
    await audit.rollback(event.id, userId, workspaceId);

    const result = await restorer.restore(id, workspaceId, userId);

    expect(result.expenses).toEqual([expect.objectContaining({ status: 'already_back' })]);
    expect(result.transactionId).toBe(expenseId);
    expect((await live(id))?.transactionId).toBe(expenseId);
  });

  it('does not undo a delete a second time: an expense undone and then deleted on purpose stays deleted', async () => {
    const { id, expenseId } = await trashedWithExpense();
    const [event] = await dataSource.query(
      `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'delete'`,
      [expenseId],
    );
    // Undone from the activity log (or by half a restore), then deleted by hand, deliberately.
    await audit.rollback(event.id, userId, workspaceId);
    expect(await txRepo.findOneBy({ id: expenseId })).not.toBeNull();
    await txDelete.remove([expenseId], workspaceId, userId);
    expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();

    const result = await restorer.restore(id, workspaceId, userId);

    expect(result.expenses).toEqual([
      expect.objectContaining({ transactionId: expenseId, status: 'already_undone' }),
    ]);
    expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();
    expect(result.transactionId).toBeNull();
    expect((await live(id))?.deletedAt).toBeNull();
    expect((await live(id))?.transactionId).toBeNull();
  });

  it('warns when the expense was typed in again by hand: restored, with the other row named', async () => {
    const amount = 41.5;
    const { id, expenseId } = await trashedWithExpense(amount);
    const typed = await txRepo.save(
      txRepo.create({
        workspaceId,
        transactionDate: new Date(`${DAY}T00:00:00`),
        counterpartyName: 'acme store',
        paymentPurpose: 'ACME Store',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        amount,
        debit: amount,
        credit: null,
        isVerified: true,
      }),
    );

    const result = await restorer.restore(id, workspaceId, userId);

    expect(result.expenses).toEqual([
      expect.objectContaining({
        transactionId: expenseId,
        status: 'restored',
        possibleDuplicateOf: typed.id,
      }),
    ]);
    // Not refused: both rows are there.
    expect(await txRepo.findOneBy({ id: expenseId })).not.toBeNull();
    expect(await txRepo.findOneBy({ id: typed.id })).not.toBeNull();
  });

  describe('a repeated expense that is private to someone', () => {
    const member = async (name: string) => {
      const user = await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `member-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name,
          workspaceId,
        }),
      );
      const [{ id }] = await dataSource.query(
        "INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'member') RETURNING id",
        [workspaceId, user.id],
      );
      return id as string;
    };
    const privateTwin = (amount: number, ownerMemberId: string) =>
      txRepo.save(
        txRepo.create({
          workspaceId,
          transactionDate: new Date(`${DAY}T00:00:00`),
          counterpartyName: 'ACME Store',
          paymentPurpose: 'ACME Store',
          currency: 'EUR',
          transactionType: TransactionType.EXPENSE,
          amount,
          debit: amount,
          credit: null,
          isVerified: true,
          isPrivate: true,
          ownerMemberId,
        }),
      );

    it("does not say another member's private row repeats it, nor give its id", async () => {
      const other = await member('Member Two');
      const caller = await member('Member Three');
      const { id } = await trashedWithExpense(52.25);
      await privateTwin(52.25, other);

      const result = await restorer.restore(id, workspaceId, userId, undefined, caller);

      expect(result.expenses[0]?.status).toBe('restored');
      expect(result.expenses[0]).not.toHaveProperty('possibleDuplicateOf');
      expect(JSON.stringify(result)).not.toContain(other);
    });

    it("warns about the restorer's own private row", async () => {
      const caller = await member('Member Four');
      const { id } = await trashedWithExpense(63.75);
      const own = await privateTwin(63.75, caller);

      const result = await restorer.restore(id, workspaceId, userId, undefined, caller);

      expect(result.expenses[0]).toMatchObject({ status: 'restored', possibleDuplicateOf: own.id });
    });
  });

  it('says nothing about a duplicate when no other row repeats it', async () => {
    const { id } = await trashedWithExpense(31.17);
    const result = await restorer.restore(id, workspaceId, userId);
    expect(result.expenses[0]).not.toHaveProperty('possibleDuplicateOf');
  });

  it('refuses a receipt that is not in the trash, and one that is not there', async () => {
    const id = await receipt();
    await expect(restorer.restore(id, workspaceId, userId)).rejects.toMatchObject({
      status: 409,
      response: { code: 'RECEIPT_NOT_IN_TRASH' },
    });
    await expect(restorer.restore(randomUUID(), workspaceId, userId)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('restores once when two restores arrive together, and undoes each event once', async () => {
    const { id } = await trashedWithExpense();
    const rollback = vi.spyOn(audit, 'rollbackDeleteWithin');

    const settled = await Promise.allSettled([
      restorer.restore(id, workspaceId, userId),
      restorer.restore(id, workspaceId, userId),
    ]);

    expect(settled.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const refused = settled.find(result => result.status === 'rejected') as PromiseRejectedResult;
    expect(refused.reason).toMatchObject({ status: 409 });
    expect(rollback).toHaveBeenCalledTimes(1);
    rollback.mockRestore();
    await expect(restorer.restore(id, workspaceId, userId)).rejects.toMatchObject({ status: 409 });
  });

  it('does not reach into another workspace', async () => {
    const { id } = await trashedWithExpense();

    await expect(restorer.restore(id, otherWorkspaceId, userId)).rejects.toMatchObject({
      status: 404,
    });

    expect((await stored(id)).deletedAt).not.toBeNull();
    expect((await trashList.list(otherWorkspaceId, {}, null)).receipts).toEqual([]);
  });

  it('needs the scope that books a row on a scoped API key, only when an expense comes back', async () => {
    const { id } = await trashedWithExpense();
    const statementsOnly = { scopes: ['statement.edit'] };

    await expect(restorer.restore(id, workspaceId, userId, statementsOnly)).rejects.toMatchObject({
      status: 403,
    });
    expect((await stored(id)).deletedAt).not.toBeNull();

    const result = await restorer.restore(id, workspaceId, userId, {
      scopes: ['statement.edit', 'statement.upload'],
    });
    expect(result.expenses[0]?.status).toBe('restored');

    const plain = await receipt();
    await receipts.delete(plain, workspaceId, userId);
    await restorer.restore(plain, workspaceId, userId, statementsOnly);
    expect((await live(plain))?.deletedAt).toBeNull();
  });

  it('takes a scan\'s statement out of the trash with the receipt', async () => {
    const statementId = (
      await dataSource.getRepository(Statement).save(
        dataSource.getRepository(Statement).create({
          userId,
          workspaceId,
          fileName: 'scan.jpg',
          filePath: `/tmp/${randomUUID()}.jpg`,
          fileType: FileType.IMAGE,
          fileSize: 1,
          fileHash: randomUUID(),
          bankName: BankName.OTHER,
          status: StatementStatus.COMPLETED,
          currency: 'EUR',
        } as never),
      )
    ).id;
    const id = await receipt({ source: ReceiptSource.SCAN, statementId });
    await receipts.delete(id, workspaceId, userId);
    expect((await dataSource.getRepository(Statement).findOneByOrFail({ id: statementId })).deletedAt).not.toBeNull();

    const result = await restorer.restore(id, workspaceId, userId);

    expect(result.statementRestored).toBe(true);
    expect((await dataSource.getRepository(Statement).findOneByOrFail({ id: statementId })).deletedAt).toBeNull();
  });

  it('restores every part of a split receipt, and points the receipt at the part it had', async () => {
    const splitGroupId = randomUUID();
    const part = (amount: number) =>
      txRepo
        .save(
          txRepo.create({
            workspaceId,
            transactionDate: new Date(`${DAY}T00:00:00`),
            counterpartyName: 'ACME Store',
            paymentPurpose: 'ACME Store',
            currency: 'EUR',
            transactionType: TransactionType.EXPENSE,
            amount,
            debit: amount,
            credit: null,
            isVerified: true,
            categoryId,
            splitGroupId,
          }),
        )
        .then(saved => saved.id);
    const parts = [await part(10), await part(8), await part(7)];
    const id = await receipt({ transactionId: parts[1], createdTransaction: true });
    await receipts.delete(id, workspaceId, userId);
    expect((await stored(id)).trashedExpenseAuditIds).toHaveLength(3);

    const result = await restorer.restore(id, workspaceId, userId);

    expect(result.expenses.map(expense => expense.status)).toEqual(['restored', 'restored', 'restored']);
    expect(result.transactionId).toBe(parts[1]);
    expect((await live(id))?.transactionId).toBe(parts[1]);
    expect(await txRepo.countBy({ workspaceId, splitGroupId })).toBe(3);
  });

  it("never undoes another workspace's events: ids it holds that are not its own count as expired", async () => {
    const { id: foreignId, expenseId: foreignExpense } = await trashedWithExpense();
    const foreignEvents = (await stored(foreignId)).trashedExpenseAuditIds ?? [];
    const other = await receiptRepo.save(
      receiptRepo.create({
        userId,
        workspaceId: otherWorkspaceId,
        source: ReceiptSource.UPLOAD,
        subject: 'Restored from a backup',
        sender: 'x@example.com',
        receivedAt: new Date(DAY),
        status: ReceiptStatus.PARSED,
      }),
    );
    await receiptRepo.update(
      { id: other.id },
      { deletedAt: new Date(), trashedExpenseAuditIds: [...foreignEvents, randomUUID()] },
    );

    const result = await restorer.restore(other.id, otherWorkspaceId, userId);

    expect(result.expenses.map(expense => expense.reason)).toEqual([
      'RECEIPT_EXPENSE_EXPIRED',
      'RECEIPT_EXPENSE_EXPIRED',
    ]);
    expect((await live(other.id))?.deletedAt).toBeNull();
    // The other workspace's expense stays deleted, and its receipt stays in the trash.
    expect(await txRepo.findOneBy({ id: foreignExpense })).toBeNull();
    expect((await stored(foreignId)).deletedAt).not.toBeNull();
  });

  describe('the trash list', () => {
    it('lists this workspace\'s trashed receipts only, newest delete first, paginated', async () => {
      const list = await trashList.list(workspaceId, { limit: 100 } as never, null);
      const before = list.total;
      const liveOne = await receipt({ subject: 'List live' });
      const withExpense = await trashedWithExpense();
      const without = await receipt({ subject: 'List without expense' });
      await receipts.delete(without, workspaceId, userId);
      const foreign = await receiptRepo.save(
        receiptRepo.create({
          userId,
          workspaceId: otherWorkspaceId,
          source: ReceiptSource.UPLOAD,
          subject: 'Foreign',
          sender: 'x@example.com',
          receivedAt: new Date(DAY),
          status: ReceiptStatus.PARSED,
        }),
      );
      await receiptRepo.update({ id: foreign.id }, { deletedAt: new Date() });

      const page = await trashList.list(workspaceId, { limit: 100 } as never, null);

      const ids = page.receipts.map(row => row.id);
      expect(ids).toContain(withExpense.id);
      expect(ids).toContain(without);
      expect(ids).not.toContain(liveOne);
      expect(ids).not.toContain(foreign.id);
      expect(page.total).toBe(before + 2);
      expect(page.receipts[0]?.id).toBe(without);
      const row = page.receipts.find(item => item.id === withExpense.id);
      expect(row).toMatchObject({ vendor: 'ACME Store', amount: AMOUNT, currency: 'EUR', date: DAY, hadExpense: true });
      expect(page.receipts.find(item => item.id === without)?.hadExpense).toBe(false);

      const firstPage = await trashList.list(workspaceId, { limit: 1, offset: 0 } as never, null);
      const secondPage = await trashList.list(workspaceId, { limit: 1, offset: 1 } as never, null);
      expect(firstPage.receipts).toHaveLength(1);
      expect(secondPage.receipts[0]?.id).not.toBe(firstPage.receipts[0]?.id);
      expect(firstPage.total).toBe(page.total);
    });
  });
});
