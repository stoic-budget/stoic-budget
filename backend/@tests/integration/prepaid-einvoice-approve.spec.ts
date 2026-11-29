/**
 * Integration test — a prepaid e-invoice approved on its own, then its bank
 * statement, against a real Postgres (#1130).
 *
 * The receipt keeps the invoice total. A partly prepaid invoice books only the
 * amount still due on its own row: the deposit was paid before and is its own
 * bank row. The bank row for the rest then repeats that booked row to the cent
 * and is flagged, so the invoice counts once. A fully prepaid invoice books the
 * total, which is the payment the bank shows.
 */
import { randomUUID } from 'node:crypto';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  Receipt,
  ReceiptSource,
  ReceiptStatus,
  Transaction,
  TransactionType,
  User,
  Workspace,
} from '../../src/entities';
import { AuditService } from '../../src/modules/audit/audit.service';
import { ReceiptsService } from '../../src/modules/receipts/receipts.service';
import { ReceiptProcessorService } from '../../src/modules/receipts/services/receipt-processor.service';
import { ManualRowDuplicateService } from '../../src/modules/transactions/services/manual-row-duplicate.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_prepaid_einvoice_${process.pid}`;

function scratchUrl(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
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

const TOTAL = 336.9;
const INVOICE_DAY = '2026-09-10';
const VENDOR = 'ACME Supplies GmbH';

describe('a prepaid e-invoice approved on its own counts once (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let receiptRepo: Repository<Receipt>;
  let receipts: ReceiptsService;
  let duplicates: ManualRowDuplicateService;
  let workspaceId: string;
  let userId: string;

  const invoiceReceipt = async (amountDue: number) =>
    (
      await receiptRepo.save(
        receiptRepo.create({
          userId,
          workspaceId,
          source: ReceiptSource.UPLOAD,
          subject: 'invoice.xml',
          sender: 'me',
          receivedAt: new Date(INVOICE_DAY),
          status: ReceiptStatus.DRAFT,
          parsedData: {
            date: INVOICE_DAY,
            amount: TOTAL,
            currency: 'EUR',
            vendor: VENDOR,
            transactionType: 'expense',
            einvoice: { amountDue, prepaid: TOTAL - amountDue } as never,
          },
        }),
      )
    ).id;

  /** The bank's row, as a statement import hands it over: not saved yet. */
  const bankRow = (amount: number) =>
    txRepo.create({
      workspaceId,
      transactionDate: new Date('2026-09-11'),
      counterpartyName: VENDOR,
      paymentPurpose: 'Invoice',
      currency: 'EUR',
      transactionType: TransactionType.EXPENSE,
      amount,
      debit: amount,
      credit: null,
      isVerified: false,
      isDuplicate: false,
    });

  beforeAll(async () => {
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.query(`CREATE DATABASE ${SCRATCH_DB}`);
    await admin.end();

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
        ManualRowDuplicateService,
        WorkspaceCurrencyService,
        { provide: ReceiptProcessorService, useValue: {} },
        { provide: EventEmitter2, useValue: { emit: vi.fn(() => true), emitAsync: vi.fn(async () => []) } },
        { provide: AuditService, useValue: { createEvent: vi.fn(), createBatch: vi.fn() } },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    receipts = moduleRef.get(ReceiptsService);
    duplicates = moduleRef.get(ManualRowDuplicateService);
    txRepo = dataSource.getRepository(Transaction);
    receiptRepo = dataSource.getRepository(Receipt);

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Invoice WS', currency: 'EUR' })
    ).id;
    userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `member-1-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  afterEach(async () => {
    await receiptRepo.delete({ workspaceId });
    await txRepo.delete({ workspaceId });
  });

  it('a partly prepaid invoice books what is still due, and its bank row is flagged', async () => {
    const due = 200;
    const id = await invoiceReceipt(due);
    const result = await receipts.approve(id, workspaceId, userId, { attachTo: null });
    expect(Number(result?.transaction.amount)).toBe(due);
    expect((await receiptRepo.findOneByOrFail({ id })).parsedData?.amount).toBe(TOTAL);

    const later = bankRow(due);
    expect(await duplicates.flagRepeats([later], workspaceId)).toBe(1);
    expect(later).toMatchObject({ isDuplicate: true, duplicateOfId: result?.transaction.id });
  });

  it('a fully prepaid invoice books its total, and its bank row is flagged', async () => {
    const id = await invoiceReceipt(0);
    const result = await receipts.approve(id, workspaceId, userId, { attachTo: null });
    expect(Number(result?.transaction.amount)).toBe(TOTAL);

    const later = bankRow(TOTAL);
    expect(await duplicates.flagRepeats([later], workspaceId)).toBe(1);
    expect(later.duplicateOfId).toBe(result?.transaction.id);
  });
});
