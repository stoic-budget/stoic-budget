/**
 * Integration test: many category picks on one-row statements at once, on a pool of 5 connections.
 * A pick holds one DB transaction and edits the statement's only row inside it; everything it
 * reads or writes while that is open must go through the same connection, or a handful of
 * parallel picks use up the pool waiting for each other and the whole API hangs (#1927 review).
 */
import { randomUUID } from 'node:crypto';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Client } from 'pg';
import { DataSource } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  BankName,
  Category,
  CategoryType,
  FileType,
  Statement,
  StatementStatus,
  Transaction,
  TransactionType,
  User,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from '../../src/entities';
import { AuditEvent, EntityType } from '../../src/entities/audit-event.entity';
import { AuditService } from '../../src/modules/audit/audit.service';
import { AuditDescriptionService } from '../../src/modules/audit/description/audit-description.service';
import { RollbackService } from '../../src/modules/audit/rollback/rollback.service';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { StatementsService } from '../../src/modules/statements/statements.service';
import { StorageAccessService } from '../../src/modules/storage/storage-access.service';
import { StorageFileActionsService } from '../../src/modules/storage/storage-file-actions.service';
import { TaxAssignmentService } from '../../src/modules/tax/tax-assignment.service';
import { TransactionsService } from '../../src/modules/transactions/transactions.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_category_pick_pool_${process.pid}`;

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

const POOL = 5;
const PARALLEL = 12;
/** A hang shows as this failure, not as a test that never ends. */
const HANG_MS = 30_000;

describe('category picks on one-row statements on a small pool (real Postgres)', () => {
  vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let picks: StorageFileActionsService;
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
      extra: { max: POOL },
    });
    await dataSource.initialize();
    await dataSource.runMigrations();

    const moduleRef = await Test.createTestingModule({
      providers: [
        StorageFileActionsService,
        StorageAccessService,
        TransactionsService,
        AuditService,
        RollbackService,
        AuditDescriptionService,
        { provide: StatementsService, useValue: {} },
        { provide: ExchangeRatesService, useValue: {} },
        { provide: TaxAssignmentService, useValue: {} },
        { provide: EventEmitter2, useValue: { emit: vi.fn(), emitAsync: vi.fn(async () => []) } },
        { provide: CACHE_MANAGER, useValue: { get: vi.fn(), set: vi.fn(), del: vi.fn() } },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    picks = moduleRef.get(StorageFileActionsService);

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Picks WS', currency: 'EUR' })
    ).id;
    const users = dataSource.getRepository(User);
    userId = (
      await users.save(
        users.create({
          email: `member-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
    await dataSource
      .getRepository(WorkspaceMember)
      .save({ workspaceId, userId, role: WorkspaceRole.OWNER });
    categoryId = (
      await dataSource.getRepository(Category).save({
        workspaceId,
        userId,
        name: 'Office supplies',
        type: CategoryType.EXPENSE,
      })
    ).id;
  });

  afterAll(async () => {
    await dataSource?.destroy();
    await onServer(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
  });

  const oneRowStatement = async (index: number) => {
    const statements = dataSource.getRepository(Statement);
    const statement = await statements.save(
      statements.create({
        userId,
        workspaceId,
        fileName: `manual-entry-${index}.csv`,
        filePath: `/tmp/${randomUUID()}.csv`,
        fileType: FileType.CSV,
        fileSize: 1,
        fileHash: randomUUID(),
        bankName: BankName.OTHER,
        status: StatementStatus.COMPLETED,
        currency: 'EUR',
      }),
    );
    const rows = dataSource.getRepository(Transaction);
    const row = await rows.save(
      rows.create({
        workspaceId,
        statementId: statement.id,
        transactionDate: new Date('2026-11-10'),
        counterpartyName: 'Stationery Example Shop',
        paymentPurpose: 'Stationery Example Shop',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        amount: 12,
        debit: 12,
        credit: null,
        isVerified: true,
      }),
    );
    return { statementId: statement.id, rowId: row.id };
  };

  it('finishes more parallel picks than the pool has connections', async () => {
    const made = await Promise.all(Array.from({ length: PARALLEL }, (_, i) => oneRowStatement(i)));

    let timer: NodeJS.Timeout | undefined;
    const hang = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`picks still waiting after ${HANG_MS} ms`)), HANG_MS);
    });
    try {
      await Promise.race([
        Promise.all(
          made.map(({ statementId }) => picks.updateFileCategory(statementId, userId, categoryId)),
        ),
        hang,
      ]);
    } finally {
      clearTimeout(timer);
    }

    for (const { statementId, rowId } of made) {
      const statement = await dataSource.getRepository(Statement).findOneByOrFail({ id: statementId });
      expect(statement.categoryId).toBe(categoryId);
      const row = await dataSource.getRepository(Transaction).findOneByOrFail({ id: rowId });
      expect(row.categoryId).toBe(categoryId);
    }
    // Each row edit wrote its history entry, through the pick's own transaction.
    const events = await dataSource.getRepository(AuditEvent).countBy({
      workspaceId,
      entityType: EntityType.TRANSACTION,
    });
    expect(events).toBe(PARALLEL);
    // The pool is free again.
    expect(await dataSource.query('SELECT 1 AS ok')).toEqual([{ ok: 1 }]);
  });
});
