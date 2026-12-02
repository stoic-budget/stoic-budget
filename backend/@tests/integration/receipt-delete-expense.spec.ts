/**
 * Integration test — deleting a receipt takes the expense its approval booked (#649).
 *
 * Approval either books a new transaction for the receipt or attaches the
 * receipt to a row that already existed (a bank or manual row). Deleting the
 * receipt deletes a row it booked, never one it was only attached to; a filed
 * row refuses the delete. A receipt approved before the app kept which it was
 * asks: the row goes only on `withExpense`. The migration fills in old
 * receipts where the stored data proves it. The receipt itself goes to the
 * trash (`receipt-trash.spec.ts`), so "gone" below is "no read finds it".
 */
import { randomUUID } from 'node:crypto';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  BankName,
  FileType,
  Receipt,
  ReceiptSource,
  ReceiptStatus,
  Statement,
  StatementStatus,
  Transaction,
  TransactionType,
  User,
  Workspace,
} from '../../src/entities';
import { ReceiptCreatedTransaction1796117349271 } from '../../src/migrations/1796117349271-ReceiptCreatedTransaction';
import { AuditService } from '../../src/modules/audit/audit.service';
import { ReceiptsService } from '../../src/modules/receipts/receipts.service';
import { approveScanReceipt } from '../../src/modules/review-inbox/scan-receipt-close';
import { ReceiptProcessorService } from '../../src/modules/receipts/services/receipt-processor.service';
import { TransactionDeleteService } from '../../src/modules/transactions/services/transaction-delete.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_receipt_delete_${process.pid}`;

function scratchUrl(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

/** Runs one statement on the server's maintenance database (create/drop the scratch one). */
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

describe('deleting a receipt and the expense it booked (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let receiptRepo: Repository<Receipt>;
  let receipts: ReceiptsService;
  let workspaceId: string;
  let userId: string;
  const audit = {
    createEvent: vi.fn(async () => ({ id: randomUUID() })),
    createBatchEvents: vi.fn(),
  };

  const row = async (fields: Partial<Transaction> = {}) =>
    (
      await txRepo.save(
        txRepo.create({
          workspaceId,
          transactionDate: new Date('2026-11-10'),
          counterpartyName: 'ACME Store',
          paymentPurpose: 'ACME Store',
          currency: 'EUR',
          transactionType: TransactionType.EXPENSE,
          amount: AMOUNT,
          debit: AMOUNT,
          credit: null,
          ...fields,
        }),
      )
    ).id;

  const statement = async () =>
    (
      await dataSource.getRepository(Statement).save(
        dataSource.getRepository(Statement).create({
          userId,
          workspaceId,
          fileName: 'bank.pdf',
          filePath: `/tmp/${randomUUID()}.pdf`,
          fileType: FileType.PDF,
          fileSize: 1,
          fileHash: randomUUID(),
          bankName: BankName.OTHER,
          status: StatementStatus.COMPLETED,
          currency: 'EUR',
        }),
      )
    ).id;

  /** An e-mailed receipt, parsed and waiting for approval. */
  const emailedReceipt = async (fields: Partial<Receipt> = {}) =>
    (
      await receiptRepo.save(
        receiptRepo.create({
          userId,
          workspaceId,
          source: ReceiptSource.IMAP,
          subject: 'Your ACME Store receipt',
          sender: 'shop@example.com',
          receivedAt: new Date('2026-11-10'),
          status: ReceiptStatus.PARSED,
          parsedData: {
            date: '2026-11-10',
            amount: AMOUNT,
            currency: 'EUR',
            vendor: 'ACME Store',
            transactionType: 'expense',
          },
          ...fields,
        }),
      )
    ).id;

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
        { provide: ReceiptProcessorService, useValue: {} },
        { provide: EventEmitter2, useValue: { emit: vi.fn(), emitAsync: vi.fn(async () => []) } },
        { provide: AuditService, useValue: audit },
        { provide: CACHE_MANAGER, useValue: { get: vi.fn(), set: vi.fn(), del: vi.fn() } },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    receipts = moduleRef.get(ReceiptsService);
    txRepo = dataSource.getRepository(Transaction);
    receiptRepo = dataSource.getRepository(Receipt);

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Receipts WS', currency: 'EUR' })
    ).id;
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
  });

  afterAll(async () => {
    await dataSource?.destroy();
    await onServer(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
  });

  it('deletes the expense approval booked, undoably, with the receipt', async () => {
    const id = await emailedReceipt();
    const approved = await receipts.approve(id, workspaceId, userId, { attachTo: null });
    const expenseId = approved?.transaction.id as string;
    expect((await receiptRepo.findOneByOrFail({ id })).createdTransaction).toBe(true);

    await receipts.delete(id, workspaceId, userId);

    expect(await receiptRepo.findOneBy({ id })).toBeNull();
    expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();
    expect(audit.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({ entityId: expenseId, action: 'delete', isUndoable: true }),
      // Written in the delete's own transaction.
      expect.anything(),
    );
  });

  it('keeps a row the receipt was only attached to', async () => {
    const manual = await row();
    const id = await emailedReceipt();
    await receipts.approve(id, workspaceId, userId, { attachTo: manual });
    expect((await receiptRepo.findOneByOrFail({ id })).createdTransaction).toBe(false);

    await receipts.delete(id, workspaceId, userId, { withExpense: true });

    expect(await receiptRepo.findOneBy({ id })).toBeNull();
    expect(await txRepo.findOneBy({ id: manual })).not.toBeNull();
  });

  it('refuses while a filed return holds the expense, and keeps both', async () => {
    const id = await emailedReceipt();
    const approved = await receipts.approve(id, workspaceId, userId, { attachTo: null });
    const expenseId = approved?.transaction.id as string;
    await txRepo.update({ id: expenseId }, { taxAmount: 0, taxLocked: true });

    await expect(receipts.delete(id, workspaceId, userId)).rejects.toMatchObject({ status: 409 });

    expect(await receiptRepo.findOneBy({ id })).not.toBeNull();
    expect(await txRepo.findOneBy({ id: expenseId })).not.toBeNull();
  });

  it('asks for an old receipt: the row goes only when the person says so', async () => {
    const kept = await row();
    const keptReceipt = await emailedReceipt({ status: ReceiptStatus.APPROVED, transactionId: kept });
    await receipts.delete(keptReceipt, workspaceId, userId);
    expect(await txRepo.findOneBy({ id: kept })).not.toBeNull();

    const gone = await row();
    const goneReceipt = await emailedReceipt({ status: ReceiptStatus.APPROVED, transactionId: gone });
    await receipts.delete(goneReceipt, workspaceId, userId, { withExpense: true });
    expect(await txRepo.findOneBy({ id: gone })).toBeNull();

    // A statement's row is a bank row: never the expense approval booked.
    const bank = await row({ statementId: await statement() });
    const bankReceipt = await emailedReceipt({ status: ReceiptStatus.APPROVED, transactionId: bank });
    await receipts.delete(bankReceipt, workspaceId, userId, { withExpense: true });
    expect(await txRepo.findOneBy({ id: bank })).not.toBeNull();
  });

  it('refuses before it trashes anything when the expense cannot go', async () => {
    const id = await emailedReceipt();
    const approved = await receipts.approve(id, workspaceId, userId, { attachTo: null });
    const expenseId = approved?.transaction.id as string;
    // A payment split into principal and interest is joined back before a delete.
    await row({ loanInterestOfId: expenseId, amount: 2, debit: 2 });
    const scan = await statement();
    await receiptRepo.update({ id }, { statementId: scan });

    await expect(receipts.delete(id, workspaceId, userId)).rejects.toMatchObject({ status: 400 });

    expect(await receiptRepo.findOneBy({ id })).not.toBeNull();
    expect(await txRepo.findOneBy({ id: expenseId })).not.toBeNull();
    expect((await dataSource.getRepository(Statement).findOneByOrFail({ id: scan })).deletedAt).toBeNull();
  });

  it('needs transaction.delete on a scoped API key to take the expense', async () => {
    const statementsOnly = { scopes: ['statement.edit'] };
    const booked = await emailedReceipt();
    const approved = await receipts.approve(booked, workspaceId, userId, { attachTo: null });
    const expenseId = approved?.transaction.id as string;

    await expect(
      receipts.delete(booked, workspaceId, userId, { apiKey: statementsOnly }),
    ).rejects.toMatchObject({ status: 403 });
    expect(await receiptRepo.findOneBy({ id: booked })).not.toBeNull();
    expect(await txRepo.findOneBy({ id: expenseId })).not.toBeNull();

    // A receipt that takes no expense needs only what deleting a receipt needs.
    const manual = await row();
    const attached = await emailedReceipt();
    await receipts.approve(attached, workspaceId, userId, { attachTo: manual });
    await receipts.delete(attached, workspaceId, userId, { apiKey: statementsOnly });
    expect(await receiptRepo.findOneBy({ id: attached })).toBeNull();

    await receipts.delete(booked, workspaceId, userId, {
      apiKey: { scopes: ['statement.edit', 'transaction.delete'] },
    });
    expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();
  });

  it('never deletes a row on a statement, whatever the receipt says', async () => {
    const bank = await row({ statementId: await statement() });
    const id = await emailedReceipt({
      status: ReceiptStatus.APPROVED,
      transactionId: bank,
      createdTransaction: true,
    });

    await receipts.delete(id, workspaceId, userId);

    expect(await receiptRepo.findOneBy({ id })).toBeNull();
    expect(await txRepo.findOneBy({ id: bank })).not.toBeNull();
  });

  it('marks a scan confirmed in Review as attached, so its delete keeps the row', async () => {
    const scanRow = await row({ statementId: await statement() });
    const id = await emailedReceipt({ source: ReceiptSource.SCAN });

    await approveScanReceipt(dataSource.manager, workspaceId, { id, metadata: null }, scanRow);

    const approved = await receiptRepo.findOneByOrFail({ id });
    expect(approved.transactionId).toBe(scanRow);
    expect(approved.createdTransaction).toBe(false);
  });

  it('fills in old receipts where the stored data proves it', async () => {
    const approvedAt = async (receiptId: string, transactionId: string) =>
      dataSource.query(
        `INSERT INTO audit_events (workspace_id, actor_type, actor_label, entity_type, entity_id, action, diff, meta)
         VALUES ($1, 'user', 'Member One', 'receipt', $2, 'update', $3, '{"approved": true}')`,
        [
          workspaceId,
          receiptId,
          JSON.stringify({ before: { transactionId: null }, after: { transactionId } }),
        ],
      );

    const bank = await row({ statementId: await statement() });
    const onBank = await emailedReceipt({ status: ReceiptStatus.APPROVED, transactionId: bank });
    await approvedAt(onBank, bank);

    const booked = await row();
    const bookedReceipt = await emailedReceipt({
      status: ReceiptStatus.APPROVED,
      transactionId: booked,
    });
    await approvedAt(bookedReceipt, booked);

    // A manual row typed an hour before the receipt was attached to it.
    const manual = await row();
    await dataSource.query(
      `UPDATE transactions SET created_at = created_at - interval '1 hour' WHERE id = $1`,
      [manual],
    );
    const onManual = await emailedReceipt({ status: ReceiptStatus.APPROVED, transactionId: manual });
    await approvedAt(onManual, manual);

    // A manual row typed 30 s before the receipt was attached to it: approval
    // books its row milliseconds before the audit entry, so this one is unknown.
    const typed = await row();
    await dataSource.query(
      `UPDATE transactions SET created_at = created_at - interval '30 seconds' WHERE id = $1`,
      [typed],
    );
    const onTyped = await emailedReceipt({ status: ReceiptStatus.APPROVED, transactionId: typed });
    await approvedAt(onTyped, typed);

    // Attaching copies the receipt's file onto the row; booking never does.
    const filed = await row();
    await dataSource.query(
      `INSERT INTO transaction_attachments (workspace_id, transaction_id, file_name, stored_file_name, mime_type, file_size)
       VALUES ($1, $2, 'receipt.pdf', 'stored.pdf', 'application/pdf', 1)`,
      [workspaceId, filed],
    );
    const onFiled = await emailedReceipt({ status: ReceiptStatus.APPROVED, transactionId: filed });
    await approvedAt(onFiled, filed);

    const migration = new ReceiptCreatedTransaction1796117349271();
    const runner = dataSource.createQueryRunner();
    try {
      await migration.down(runner);
      await migration.up(runner);
    } finally {
      await runner.release();
    }

    const marker = async (id: string) =>
      (await receiptRepo.findOneByOrFail({ id })).createdTransaction;
    expect(await marker(onBank)).toBe(false);
    expect(await marker(bookedReceipt)).toBe(true);
    expect(await marker(onManual)).toBeNull();
    expect(await marker(onTyped)).toBeNull();
    expect(await marker(onFiled)).toBeNull();
  });
});
