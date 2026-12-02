/**
 * Integration test: many receipt deletes, and many restores, at once on a pool of 5 connections.
 * A delete (or a restore) holds one transaction; everything it does while it is open must go
 * through that connection, or a handful of parallel deletes use up the pool
 * waiting for each other (pool starvation) and the app hangs.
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
import { ReceiptRestoreService } from '../../src/modules/receipts/services/receipt-restore.service';
import { ReceiptsService } from '../../src/modules/receipts/receipts.service';
import { ReceiptProcessorService } from '../../src/modules/receipts/services/receipt-processor.service';
import { TransactionDeleteService } from '../../src/modules/transactions/services/transaction-delete.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_receipt_trash_pool_${process.pid}`;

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
const PARALLEL = 8;
const PARALLEL_RESTORES = 14;

describe('receipt deletes on a small pool (real Postgres)', () => {
  vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let receipts: ReceiptsService;
  let restorer: ReceiptRestoreService;
  let workspaceId: string;
  let userId: string;
  let categoryId: string;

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
      extra: { max: 5 },
    });
    await dataSource.initialize();
    await dataSource.runMigrations();

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReceiptsService,
        ReceiptRestoreService,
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
    restorer = moduleRef.get(ReceiptRestoreService);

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

  const approvedReceipt = async () => {
    const tx = await dataSource.getRepository(Transaction).save(
      dataSource.getRepository(Transaction).create({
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
      }),
    );
    const saved = await dataSource.getRepository(Receipt).save(
      dataSource.getRepository(Receipt).create({
        userId,
        workspaceId,
        source: ReceiptSource.IMAP,
        subject: 'Your ACME Store receipt',
        sender: 'shop@example.com',
        receivedAt: new Date(DAY),
        status: ReceiptStatus.APPROVED,
        parsedData: { date: DAY, amount: AMOUNT, currency: 'EUR', vendor: 'ACME Store' },
        transactionId: tx.id,
        createdTransaction: true,
      }),
    );
    return { id: saved.id, expenseId: tx.id };
  };

  it('finishes more parallel deletes than the pool has connections', async () => {
    const made = await Promise.all(Array.from({ length: PARALLEL }, approvedReceipt));

    await Promise.all(made.map(({ id }) => receipts.delete(id, workspaceId, userId)));

    for (const { id, expenseId } of made) {
      const trashed = await dataSource
        .getRepository(Receipt)
        .findOneOrFail({ where: { id }, withDeleted: true });
      expect(trashed.deletedAt).not.toBeNull();
      expect(trashed.trashedExpenseAuditIds).toHaveLength(1);
      expect(await dataSource.getRepository(Transaction).findOneBy({ id: expenseId })).toBeNull();
    }
    // The pool is free again.
    expect(await dataSource.query('SELECT 1 AS ok')).toEqual([{ ok: 1 }]);
  });

  it('finishes more parallel restores than the pool has connections', async () => {
    const made = await Promise.all(Array.from({ length: PARALLEL_RESTORES }, approvedReceipt));
    await Promise.all(made.map(({ id }) => receipts.delete(id, workspaceId, userId)));

    const results = await Promise.all(
      made.map(({ id }) => restorer.restore(id, workspaceId, userId)),
    );

    results.forEach((result, index) => {
      expect(result.expenses).toEqual([
        expect.objectContaining({ transactionId: made[index].expenseId, status: 'restored' }),
      ]);
    });
    for (const { id, expenseId } of made) {
      const back = await dataSource.getRepository(Receipt).findOneByOrFail({ id });
      expect(back.trashedExpenseAuditIds).toBeNull();
      expect(await dataSource.getRepository(Transaction).findOneBy({ id: expenseId })).not.toBeNull();
    }
    expect(await dataSource.query('SELECT 1 AS ok')).toEqual([{ ok: 1 }]);
  });
});
