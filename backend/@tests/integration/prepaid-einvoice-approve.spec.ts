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
import { CACHE_MANAGER } from '@nestjs/cache-manager';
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
import { ReceiptMatchService } from '../../src/modules/receipts/services/receipt-match.service';
import { ReceiptProcessorService } from '../../src/modules/receipts/services/receipt-processor.service';
import { TransactionDeleteService } from '../../src/modules/transactions/services/transaction-delete.service';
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
  let matcher: ReceiptMatchService;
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
  const bankRow = (amount: number, day = '2026-09-11', payee = VENDOR) =>
    txRepo.create({
      workspaceId,
      transactionDate: new Date(day),
      counterpartyName: payee,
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
        ReceiptMatchService,
        WorkspaceCurrencyService,
        TransactionDeleteService,
        { provide: ReceiptProcessorService, useValue: {} },
        { provide: CACHE_MANAGER, useValue: { get: vi.fn(), set: vi.fn(), del: vi.fn() } },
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
    matcher = moduleRef.get(ReceiptMatchService);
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

  // The card charge at the order, five days before the invoice was issued.
  const CHARGED_BEFORE = '2026-09-05';

  it('flags a card charge made days before a fully prepaid invoice, when the statement comes later', async () => {
    const id = await invoiceReceipt(0);
    const result = await receipts.approve(id, workspaceId, userId, { attachTo: null });

    const later = bankRow(TOTAL, CHARGED_BEFORE);
    expect(await duplicates.flagRepeats([later], workspaceId)).toBe(1);
    expect(later.duplicateOfId).toBe(result?.transaction.id);
  });

  it('does not reach that far back for a row booked by hand', async () => {
    await txRepo.save({ ...bankRow(TOTAL, INVOICE_DAY), isVerified: true });
    const later = bankRow(TOTAL, CHARGED_BEFORE);
    expect(await duplicates.flagRepeats([later], workspaceId)).toBe(0);
  });

  it('attaches a fully prepaid invoice to the card charge already in the books', async () => {
    const charge = await txRepo.save({ ...bankRow(TOTAL, CHARGED_BEFORE), isVerified: true });
    const id = await invoiceReceipt(0);
    const receipt = await receiptRepo.findOneByOrFail({ id });
    expect((await matcher.suggest(receipt))?.transactionIds).toEqual([charge.id]);
    await receiptRepo.save(receipt);

    const result = await receipts.approve(id, workspaceId, userId);
    expect(result?.attached).toBe(true);
    expect(result?.transaction.id).toBe(charge.id);
    expect(await txRepo.countBy({ workspaceId })).toBe(1);
  });

  it('books what was entered once the amount of a partly prepaid invoice is edited', async () => {
    const id = await invoiceReceipt(200);
    const result = await receipts.approve(id, workspaceId, userId, { attachTo: null });
    const rowId = result?.transaction.id as string;
    const receipt = await receiptRepo.findOneByOrFail({ id });

    // The form sends back what it loaded, the XML summary included.
    for (const entered of [350, 150]) {
      await receipts.update(
        id,
        workspaceId,
        { parsedData: { ...receipt.parsedData, amount: entered } },
        userId,
      );
      expect(Number((await txRepo.findOneByOrFail({ id: rowId })).amount)).toBe(entered);
    }
    const edited = await receiptRepo.findOneByOrFail({ id });
    expect(edited.parsedData?.einvoice).toMatchObject({ amountDue: null, prepaid: null });
  });

  // A charge of the same price a month before the invoice: another payment.
  const MONTH_BEFORE = '2026-08-11';
  const OTHER_PAYEE = 'Example Streaming';

  it('pairs the closest charge, not the first one in the statement', async () => {
    for (const earlierPayee of [OTHER_PAYEE, VENDOR]) {
      const id = await invoiceReceipt(0);
      const result = await receipts.approve(id, workspaceId, userId, { attachTo: null });
      const earlier = bankRow(TOTAL, MONTH_BEFORE, earlierPayee);
      const real = bankRow(TOTAL, '2026-09-08');
      expect(await duplicates.flagRepeats([earlier, real], workspaceId)).toBe(1);
      expect(real.duplicateOfId).toBe(result?.transaction.id);
      expect(earlier.isDuplicate).toBe(false);
      await receiptRepo.delete({ workspaceId });
      await txRepo.delete({ workspaceId });
    }
  });

  it("does not let another payee's charge a month earlier take the invoice's place", async () => {
    const id = await invoiceReceipt(0);
    await receipts.approve(id, workspaceId, userId, { attachTo: null });
    const march = bankRow(TOTAL, MONTH_BEFORE, OTHER_PAYEE);
    expect(await duplicates.flagRepeats([march], workspaceId)).toBe(0);
    expect(march.isDuplicate).toBe(false);
  });

  it('knows the seller in the cut names a card or PayPal charge carries', async () => {
    for (const payee of ['PAYPAL *ACMESUPPL', 'ACME SP 1234 MUNICH']) {
      const id = await invoiceReceipt(0);
      const result = await receipts.approve(id, workspaceId, userId, { attachTo: null });
      const charge = bankRow(TOTAL, CHARGED_BEFORE, payee);
      expect(await duplicates.flagRepeats([charge], workspaceId)).toBe(1);
      expect(charge.duplicateOfId).toBe(result?.transaction.id);
      await receiptRepo.delete({ workspaceId });
      await txRepo.delete({ workspaceId });
    }
  });

  it("pairs the seller's charge, not another payee's of the price nearer the invoice", async () => {
    const id = await invoiceReceipt(0);
    const result = await receipts.approve(id, workspaceId, userId, { attachTo: null });
    const other = bankRow(TOTAL, '2026-09-09', OTHER_PAYEE);
    const paypal = bankRow(TOTAL, CHARGED_BEFORE, 'PAYPAL *ACMESUPPL');
    expect(await duplicates.flagRepeats([other, paypal], workspaceId)).toBe(1);
    expect(paypal.duplicateOfId).toBe(result?.transaction.id);
    expect(other.isDuplicate).toBe(false);
  });

  it("does not take a company sharing a generic word for the seller", async () => {
    const id = await invoiceReceipt(0);
    await receipts.approve(id, workspaceId, userId, { attachTo: null });
    const globex = bankRow(TOTAL, CHARGED_BEFORE, 'Globex Software Ltd');
    expect(await duplicates.flagRepeats([globex], workspaceId)).toBe(0);
  });
});
