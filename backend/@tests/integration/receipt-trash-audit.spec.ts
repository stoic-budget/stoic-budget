/**
 * Integration test — receipt trash with the real audit trail (#649).
 *
 * The audit ids a trashed receipt keeps are those of real, undoable events a
 * rollback can find, one per expense row (a split receipt has several). The
 * delete is one database transaction: a step that fails (the audit write, the
 * trash mark, the scan's statement; each made to fail by a trigger) leaves the
 * receipt, its expense and its statement exactly as they were.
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
import { TransactionDeleteService } from '../../src/modules/transactions/services/transaction-delete.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_receipt_trash_audit_${process.pid}`;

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

/** A trigger that refuses the one write a delete step makes, so that step fails for real. */
const failOn = (name: string, table: string, event: 'INSERT' | 'UPDATE', condition: string) => [
  `CREATE OR REPLACE FUNCTION ${name}_fn() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION '${name} injected'; END $$ LANGUAGE plpgsql`,
  `CREATE TRIGGER ${name} BEFORE ${event} ON ${table} FOR EACH ROW WHEN (${condition}) EXECUTE FUNCTION ${name}_fn()`,
];

describe('receipt trash with the real audit trail (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let receiptRepo: Repository<Receipt>;
  let receipts: ReceiptsService;
  let audit: AuditService;
  let workspaceId: string;
  let userId: string;
  let categoryId: string;

  const row = async (fields: Partial<Transaction> = {}) =>
    (
      await txRepo.save(
        txRepo.create({
          workspaceId,
          transactionDate: new Date(DAY),
          counterpartyName: 'ACME Store',
          paymentPurpose: 'ACME Store',
          currency: 'EUR',
          transactionType: TransactionType.EXPENSE,
          amount: AMOUNT,
          debit: AMOUNT,
          credit: null,
          isVerified: true,
          categoryId,
          ...fields,
        }),
      )
    ).id;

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
          status: ReceiptStatus.APPROVED,
          parsedData: { date: DAY, amount: AMOUNT, currency: 'EUR', vendor: 'ACME Store' },
          ...fields,
        }),
      )
    ).id;

  const stored = (id: string) => receiptRepo.findOneOrFail({ where: { id }, withDeleted: true });
  const sql = async (statements: string[]) => {
    for (const statement of statements) await dataSource.query(statement);
  };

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
        AuditService,
        RollbackService,
        AuditDescriptionService,
        { provide: ReceiptProcessorService, useValue: {} },
        { provide: EventEmitter2, useValue: { emit: vi.fn(), emitAsync: vi.fn(async () => []) } },
        { provide: CACHE_MANAGER, useValue: { get: vi.fn(), set: vi.fn(), del: vi.fn() } },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    receipts = moduleRef.get(ReceiptsService);
    audit = moduleRef.get(AuditService);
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
    categoryId = (
      await dataSource.getRepository(Category).save({
        workspaceId,
        userId,
        name: 'Groceries',
        type: CategoryType.EXPENSE,
      })
    ).id;
  });

  afterAll(async () => {
    await dataSource?.destroy();
    await onServer(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
  });

  it('a split receipt stores one real, undoable audit event per part, in order', async () => {
    const splitGroupId = randomUUID();
    const parts = [
      await row({ splitGroupId, amount: 10, debit: 10 }),
      await row({ splitGroupId, amount: 8, debit: 8 }),
      await row({ splitGroupId, amount: 7, debit: 7 }),
    ];
    const id = await receipt({ transactionId: parts[0], createdTransaction: true });

    await receipts.delete(id, workspaceId, userId);

    const trashed = await stored(id);
    expect(trashed.deletedAt).not.toBeNull();
    const ids = trashed.trashedExpenseAuditIds ?? [];
    expect(ids).toHaveLength(3);
    const events = await Promise.all(ids.map(eventId => audit.findEventById(eventId, workspaceId)));
    // Written in the order the rows were deleted (by id), one per part.
    expect(events.map(event => event?.entityId)).toEqual([...parts].sort());
    for (const event of events) {
      expect(event).toMatchObject({ entityType: 'transaction', action: 'delete', isUndoable: true });
    }
    for (const part of parts) expect(await txRepo.findOneBy({ id: part })).toBeNull();
    // Real events a rollback can find: each brings its part back.
    for (const eventId of ids) {
      expect(await audit.rollback(eventId, userId, workspaceId)).toMatchObject({ success: true });
    }
    expect(await txRepo.countBy({ workspaceId, splitGroupId })).toBe(3);
  });

  it('two deletes of one receipt at once both answer like the first: one expense delete, one trail entry each', async () => {
    for (let round = 0; round < 5; round += 1) {
      const expenseId = await row({ counterpartyName: `ACME ${randomUUID().slice(0, 6)}` });
      const id = await receipt({ transactionId: expenseId, createdTransaction: true });

      const settled = await Promise.allSettled([
        receipts.delete(id, workspaceId, userId),
        receipts.delete(id, workspaceId, userId),
      ]);

      expect(settled.map(result => result.status)).toEqual(['fulfilled', 'fulfilled']);
      const trashed = await stored(id);
      expect(trashed.deletedAt).not.toBeNull();
      expect(trashed.trashedExpenseAuditIds).toHaveLength(1);
      expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();
      const entries = (entityId: string) =>
        dataSource.query(`SELECT 1 FROM audit_events WHERE entity_id = $1 AND action = 'delete'`, [entityId]);
      expect(await entries(expenseId)).toHaveLength(1);
      expect(await entries(id)).toHaveLength(1);
      // And once more, later: still a no-op.
      await receipts.delete(id, workspaceId, userId);
      expect(await entries(id)).toHaveLength(1);
    }
  });

  describe('a step that fails leaves the receipt untouched, never live without its expense', () => {
    const scenario = async () => {
      const expenseId = await row({ counterpartyName: `ACME ${randomUUID().slice(0, 6)}` });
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
      const id = await receipt({ transactionId: expenseId, createdTransaction: true, statementId });
      return { id, expenseId, statementId };
    };

    const unchanged = async ({ id, expenseId, statementId }: Awaited<ReturnType<typeof scenario>>) => {
      const kept = await stored(id);
      expect(kept.deletedAt).toBeNull();
      expect(kept.trashedExpenseAuditIds).toBeNull();
      expect(kept.transactionId).toBe(expenseId);
      expect(await txRepo.findOneBy({ id: expenseId })).not.toBeNull();
      expect(
        (await dataSource.getRepository(Statement).findOneByOrFail({ id: statementId })).deletedAt,
      ).toBeNull();
      const events = await dataSource.query(
        `SELECT 1 FROM audit_events WHERE entity_id = $1 AND action = 'delete'`,
        [expenseId],
      );
      expect(events).toHaveLength(0);
    };

    const finished = async ({ id, expenseId }: Awaited<ReturnType<typeof scenario>>) => {
      await receipts.delete(id, workspaceId, userId);
      const trashed = await stored(id);
      expect(trashed.deletedAt).not.toBeNull();
      expect(trashed.trashedExpenseAuditIds).toHaveLength(1);
      expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();
    };

    it.each([
      ['the audit event cannot be written', 'fail_audit', 'audit_events', 'INSERT', "NEW.entity_type = 'transaction'"],
      ['the receipt cannot be marked trashed', 'fail_receipt', 'receipts', 'UPDATE', 'NEW.deleted_at IS NOT NULL'],
      ["the scan's statement cannot be trashed", 'fail_statement', 'statements', 'UPDATE', 'NEW.deleted_at IS NOT NULL'],
    ] as const)('when %s', async (_label, name, table, event, condition) => {
      const state = await scenario();
      await sql(failOn(name, table, event, condition));
      try {
        await expect(receipts.delete(state.id, workspaceId, userId)).rejects.toThrow(/injected/);
        await unchanged(state);
      } finally {
        await sql([`DROP TRIGGER ${name} ON ${table}`]);
      }
      // The same delete, retried, goes through whole.
      await finished(state);
    });
  });
});
