/**
 * Integration test — editing an approved receipt moves the figures, against a real Postgres.
 *
 * Every figure (dashboard, reports, budgets, forecast) sums transactions, not
 * receipts. A receipt keeps its own copy of the fields, so an edit has to reach
 * the row it booked, or the documents list shows one date and every number
 * another. The row the receipt booked itself (a scan's row, or the one approval
 * created) follows the receipt; a bank row it was attached to keeps the bank's
 * date and amount and takes only the category. A filed row does not move.
 */
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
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
  TransactionCategorySource,
  TransactionType,
  User,
  Workspace,
} from '../../src/entities';
import { AuditService } from '../../src/modules/audit/audit.service';
import { BalanceService } from '../../src/modules/balance/balance.service';
import { BudgetWithinLimitService } from '../../src/modules/budgets/budget-within-limit.service';
import { BudgetsService } from '../../src/modules/budgets/budgets.service';
import { DashboardService } from '../../src/modules/dashboard/dashboard.service';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { GoalsService } from '../../src/modules/goals/goals.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { ReceiptProcessorService } from '../../src/modules/receipts/services/receipt-processor.service';
import { TransactionDeleteService } from '../../src/modules/transactions/services/transaction-delete.service';
import { TRANSACTIONS_MONEY_CHANGED } from '../../src/modules/receipts/helpers/booked-row';
import { ReceiptsService } from '../../src/modules/receipts/receipts.service';
import { SubscriptionsService } from '../../src/modules/subscriptions/subscriptions.service';
import { TaxReserveService } from '../../src/modules/tax/tax-reserve.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_receipt_edit_${process.pid}`;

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

const pad = (value: number) => String(value).padStart(2, '0');
const isoDay = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const now = new Date();
const LAST_MONTH = isoDay(new Date(now.getFullYear(), now.getMonth() - 1, 10));
const MONTH_BEFORE = isoDay(new Date(now.getFullYear(), now.getMonth() - 2, 21));

describe('editing an approved receipt reaches the figures (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let receiptRepo: Repository<Receipt>;
  let workspaceId: string;
  let userId: string;
  let softwareId: string;
  let travelId: string;
  let receipts: ReceiptsService;
  let dashboard: DashboardService;
  // `emit` tells what follows a row's money (a goal contribution) that the row moved.
  const events = { emit: vi.fn(() => true), emitAsync: vi.fn(async () => []) };

  const statement = async (fields: Partial<Statement> = {}) =>
    (
      await dataSource.getRepository(Statement).save(
        dataSource.getRepository(Statement).create({
          userId,
          workspaceId,
          fileName: 'doc.pdf',
          filePath: `/tmp/${randomUUID()}.pdf`,
          fileType: FileType.PDF,
          fileSize: 1,
          fileHash: randomUUID(),
          bankName: BankName.OTHER,
          status: StatementStatus.COMPLETED,
          currency: 'USD',
          ...fields,
        }),
      )
    ).id;

  const row = async (fields: Partial<Transaction>) =>
    (
      await txRepo.save(
        txRepo.create({
          workspaceId,
          transactionDate: new Date(`${LAST_MONTH}T00:00:00`),
          counterpartyName: 'Vendor',
          paymentPurpose: 'Vendor',
          currency: 'USD',
          transactionType: TransactionType.EXPENSE,
          amount: 50,
          debit: 50,
          credit: null,
          isVerified: true,
          categoryId: softwareId,
          ...fields,
        }),
      )
    ).id;

  const approvedReceipt = async (fields: Partial<Receipt>) =>
    (
      await receiptRepo.save(
        receiptRepo.create({
          userId,
          workspaceId,
          source: ReceiptSource.SCAN,
          subject: 'Receipt',
          sender: 'me',
          receivedAt: new Date(LAST_MONTH),
          status: ReceiptStatus.APPROVED,
          parsedData: {
            date: '',
            amount: 50,
            currency: 'USD',
            vendor: 'Vendor',
            categoryId: softwareId,
            transactionType: 'expense',
          },
          ...fields,
        }),
      )
    ).id;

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

    const rates = {
      getRate: vi.fn(async () => 1),
      getRateOrNull: vi.fn(async () => 1),
      convert: vi.fn(async (amount: number) => amount),
      coverageForWorkspace: vi.fn(async () => []),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReceiptsService,
        DashboardService,
        BudgetsService,
        BudgetWithinLimitService,
        WorkspaceCurrencyService,
        TransactionDeleteService,
        { provide: ReceiptProcessorService, useValue: {} },
        { provide: EventEmitter2, useValue: events },
        { provide: AuditService, useValue: { createEvent: vi.fn(), createBatch: vi.fn() } },
        { provide: ExchangeRatesService, useValue: rates },
        { provide: GoalsService, useValue: { findAll: vi.fn(async () => []) } },
        {
          provide: SubscriptionsService,
          useValue: { getSummary: vi.fn(async () => ({ totalMonthlyCost: 0 })) },
        },
        { provide: TaxReserveService, useValue: { getReserve: vi.fn(async () => null) } },
        { provide: BalanceService, useValue: {} },
        { provide: NotificationsService, useValue: { createForWorkspaceMembers: vi.fn() } },
        { provide: CACHE_MANAGER, useValue: { get: vi.fn(), set: vi.fn(), del: vi.fn() } },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    receipts = moduleRef.get(ReceiptsService);
    dashboard = moduleRef.get(DashboardService);
    txRepo = dataSource.getRepository(Transaction);
    receiptRepo = dataSource.getRepository(Receipt);

    const workspaces = dataSource.getRepository(Workspace);
    workspaceId = (await workspaces.save({ name: 'Receipt WS', currency: 'USD' })).id;
    userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `receipt-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Receipt Tester',
          workspaceId,
        }),
      )
    ).id;
    const categories = dataSource.getRepository(Category);
    softwareId = (
      await categories.save({ workspaceId, userId, name: 'Software', type: CategoryType.EXPENSE })
    ).id;
    travelId = (
      await categories.save({ workspaceId, userId, name: 'Travel', type: CategoryType.EXPENSE })
    ).id;
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  const spentIn = async (day: string) =>
    (await dashboard.getDashboard(userId, workspaceId, 'month', day)).topCategories.reduce(
      (sum, category) => sum + category.amount,
      0,
    );

  it("moves a scan's own row to the receipt's new date and amount, and the month with it", async () => {
    const scan = await statement({
      fileName: 'scan.jpg',
      parsingDetails: { detectedBy: 'receipt-scan' } as Statement['parsingDetails'],
    });
    const id = await row({ statementId: scan, amount: 289, debit: 289 });
    const receiptId = await approvedReceipt({ statementId: scan, transactionId: id });
    expect(await spentIn(LAST_MONTH)).toBe(289);

    await receipts.update(
      receiptId,
      workspaceId,
      { parsedData: { date: MONTH_BEFORE, amount: 300, vendor: 'Renamed' } },
      userId,
    );

    const moved = await txRepo.findOneByOrFail({ id });
    expect(String(moved.transactionDate).slice(0, 10)).toBe(MONTH_BEFORE);
    expect(Number(moved.debit)).toBe(300);
    expect(moved.counterpartyName).toBe('Renamed');
    expect(await spentIn(LAST_MONTH)).toBe(0);
    expect(await spentIn(MONTH_BEFORE)).toBe(300);
    expect(events.emit).toHaveBeenCalledWith(TRANSACTIONS_MONEY_CHANGED, {
      workspaceId,
      transactionIds: [id],
    });
    await txRepo.delete({ id });
  });

  it("moves a scan's row while the receipt still waits in Review", async () => {
    // Before approval the scan's row exists on its statement, but the receipt
    // has no transactionId yet: Review lists that row.
    const scan = await statement({
      fileName: 'scan.jpg',
      currency: 'ARS',
      parsingDetails: { detectedBy: 'receipt-scan' } as Statement['parsingDetails'],
    });
    const id = await row({
      statementId: scan,
      currency: 'ARS',
      counterpartyName: 'Google Play',
      amount: 8.9,
      debit: 8.9,
      isVerified: false,
    });
    const receiptId = await approvedReceipt({
      statementId: scan,
      status: ReceiptStatus.DRAFT,
      parsedData: {
        date: LAST_MONTH,
        amount: 8.9,
        currency: 'ARS',
        vendor: 'Google Play',
        categoryId: softwareId,
        transactionType: 'expense',
      },
    });

    await receipts.update(
      receiptId,
      workspaceId,
      { parsedData: { currency: 'ILS', vendor: '100 Telegram Stars' } },
      userId,
    );

    const edited = await txRepo.findOneByOrFail({ id });
    expect(edited.currency).toBe('ILS');
    expect(edited.counterpartyName).toBe('100 Telegram Stars');
    expect(Number(edited.debit)).toBe(8.9);
    expect(String(edited.transactionDate).slice(0, 10)).toBe(LAST_MONTH);
    // Still waiting in Review: an edit is not an approval.
    expect(edited.isVerified).toBe(false);
    await txRepo.delete({ id });
  });

  it('moves the row an emailed receipt booked when it was approved', async () => {
    const id = await row({ amount: 12, debit: 12 });
    const receiptId = await approvedReceipt({
      source: ReceiptSource.IMAP,
      transactionId: id,
      parsedData: { date: LAST_MONTH, amount: 12, currency: 'USD', vendor: 'Shop' },
    });

    await receipts.update(
      receiptId,
      workspaceId,
      { parsedData: { amount: 15, categoryId: travelId } },
      userId,
    );

    const edited = await txRepo.findOneByOrFail({ id });
    expect(Number(edited.debit)).toBe(15);
    expect(edited.categoryId).toBe(travelId);
    // The date was not edited and stays.
    expect(String(edited.transactionDate).slice(0, 10)).toBe(LAST_MONTH);
    await txRepo.delete({ id });
  });

  it('refuses a new total on a row money was paid back for, and keeps the receipt as it was', async () => {
    const id = await row({ amount: 40, debit: 40 });
    const receiptId = await approvedReceipt({
      source: ReceiptSource.IMAP,
      transactionId: id,
      parsedData: { date: LAST_MONTH, amount: 40, currency: 'USD', vendor: 'Example Bistro' },
    });
    const back = await row({
      transactionType: TransactionType.INCOME,
      amount: 15,
      credit: 15,
      debit: null,
      reimbursementOfId: id,
    });

    await expect(
      receipts.update(receiptId, workspaceId, { parsedData: { amount: 10 } }, userId),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'TRANSACTION_REIMBURSEMENT_LINKED_EDIT' }),
    });
    expect(Number((await txRepo.findOneByOrFail({ id })).debit)).toBe(40);
    expect((await receiptRepo.findOneByOrFail({ id: receiptId })).parsedData?.amount).toBe(40);

    // Fields that leave the money alone still reach the row.
    await receipts.update(receiptId, workspaceId, { parsedData: { vendor: 'Example Grill' } }, userId);
    expect((await txRepo.findOneByOrFail({ id })).counterpartyName).toBe('Example Grill');
    await txRepo.delete({ id: back });
    await txRepo.delete({ id });
  });

  it('does not put back a category the row was given elsewhere when the form resends it (#688)', async () => {
    const id = await row({ amount: 12, debit: 12, categoryId: softwareId });
    const receiptId = await approvedReceipt({
      source: ReceiptSource.IMAP,
      transactionId: id,
      parsedData: { date: LAST_MONTH, amount: 12, currency: 'USD', vendor: 'ACME Stor', categoryId: softwareId },
    });
    // Recategorised in Review, after the receipt was approved.
    await txRepo.update({ id }, { categoryId: travelId });

    // The receipt page resends every field: the same old category with a vendor fix.
    await receipts.update(
      receiptId,
      workspaceId,
      { parsedData: { vendor: 'ACME Store', amount: 12, categoryId: softwareId } },
      userId,
    );

    const edited = await txRepo.findOneByOrFail({ id });
    expect(edited.categoryId).toBe(travelId);
    expect(edited.counterpartyName).toBe('ACME Store');
    const receipt = await receiptRepo.findOneByOrFail({ id: receiptId });
    expect(receipt.parsedData?.categorySource ?? null).not.toBe('manual');
    await txRepo.delete({ id });
  });

  it("keeps a scan row's Review category through an edit and through approval (#688)", async () => {
    const scan = await statement({
      fileName: 'scan.jpg',
      parsingDetails: { detectedBy: 'receipt-scan' } as Statement['parsingDetails'],
    });
    const id = await row({ statementId: scan, isVerified: false, categoryId: softwareId });
    const receiptId = await approvedReceipt({
      statementId: scan,
      status: ReceiptStatus.DRAFT,
      parsedData: { date: LAST_MONTH, amount: 50, currency: 'USD', vendor: 'ACME Stor', categoryId: softwareId },
    });
    await txRepo.update({ id }, { categoryId: travelId, categorySource: TransactionCategorySource.MANUAL });

    await receipts.update(
      receiptId,
      workspaceId,
      { parsedData: { vendor: 'ACME Store', amount: 50, categoryId: softwareId } },
      userId,
    );
    expect((await txRepo.findOneByOrFail({ id })).categoryId).toBe(travelId);

    await receipts.approve(receiptId, workspaceId, userId);
    const approved = await txRepo.findOneByOrFail({ id });
    expect(approved.categoryId).toBe(travelId);
    expect(approved.counterpartyName).toBe('ACME Store');
    await txRepo.delete({ id });
  });

  it("copies the receipt's category to its scan statement when it is linked", async () => {
    const scan = await statement({
      fileName: 'scan.jpg',
      parsingDetails: { detectedBy: 'receipt-scan' } as Statement['parsingDetails'],
    });
    const id = await row({ statementId: scan, isVerified: false, categoryId: softwareId });
    const receiptId = await approvedReceipt({
      status: ReceiptStatus.DRAFT,
      parsedData: { date: LAST_MONTH, amount: 50, currency: 'USD', vendor: 'ACME Store', categoryId: travelId },
    });

    // The scan linking its own statement passes no user.
    await receipts.update(receiptId, workspaceId, { statementId: scan });

    expect((await txRepo.findOneByOrFail({ id })).categoryId).toBe(travelId);
    await txRepo.delete({ id });
  });

  it('keeps the amounts of a row split by items and renames every part (#686)', async () => {
    const group = randomUUID();
    const first = await row({ amount: 30, debit: 30, splitGroupId: group, splitIndex: 0 });
    const second = await row({ amount: 20, debit: 20, splitGroupId: group, splitIndex: 1 });
    const receiptId = await approvedReceipt({
      source: ReceiptSource.IMAP,
      transactionId: first,
      parsedData: { date: LAST_MONTH, amount: 50, currency: 'USD', vendor: 'ACME Stor' },
    });

    await receipts.update(
      receiptId,
      workspaceId,
      { parsedData: { vendor: 'ACME Store', amount: 50, categoryId: travelId } },
      userId,
    );

    const parts = await txRepo.find({ where: { splitGroupId: group }, order: { splitIndex: 'ASC' } });
    expect(parts.map(part => Number(part.debit))).toEqual([30, 20]);
    expect(parts.map(part => part.counterpartyName)).toEqual(['ACME Store', 'ACME Store']);
    // Each part keeps its own category.
    expect(parts.map(part => part.categoryId)).toEqual([softwareId, softwareId]);
    await txRepo.delete({ splitGroupId: group });
  });

  it("keeps each part's own category on a scan split by items when the receipt's category changes (#2073)", async () => {
    const scan = await statement({
      fileName: 'scan.jpg',
      parsingDetails: { detectedBy: 'receipt-scan' } as Statement['parsingDetails'],
    });
    const group = randomUUID();
    const first = await row({
      statementId: scan,
      amount: 30,
      debit: 30,
      splitGroupId: group,
      splitIndex: 0,
      categoryId: softwareId,
    });
    await row({
      statementId: scan,
      amount: 20,
      debit: 20,
      splitGroupId: group,
      splitIndex: 1,
      categoryId: travelId,
    });
    const receiptId = await approvedReceipt({
      statementId: scan,
      transactionId: first,
      parsedData: { date: LAST_MONTH, amount: 50, currency: 'USD', vendor: 'ACME Store', categoryId: softwareId },
    });

    await receipts.update(receiptId, workspaceId, { parsedData: { categoryId: travelId } }, userId);

    const parts = await txRepo.find({ where: { splitGroupId: group }, order: { splitIndex: 'ASC' } });
    expect(parts.map(part => Number(part.debit))).toEqual([30, 20]);
    expect(parts.map(part => part.categoryId)).toEqual([softwareId, travelId]);
    await txRepo.delete({ splitGroupId: group });
  });

  it("keeps each part's own purpose and leaves a filed part as filed (#686)", async () => {
    const group = randomUUID();
    const first = await row({
      amount: 30,
      debit: 30,
      splitGroupId: group,
      splitIndex: 0,
      paymentPurpose: 'ACME Stor: Wireless Buds',
    });
    await row({
      amount: 20,
      debit: 20,
      splitGroupId: group,
      splitIndex: 1,
      paymentPurpose: 'ACME Stor: Cable',
      counterpartyName: 'Filed Name',
      taxLocked: true,
      taxAmount: 0,
    });
    const receiptId = await approvedReceipt({
      source: ReceiptSource.IMAP,
      transactionId: first,
      parsedData: { date: LAST_MONTH, amount: 50, currency: 'USD', vendor: 'ACME Stor' },
    });

    await receipts.update(receiptId, workspaceId, { parsedData: { vendor: 'ACME Store' } }, userId);

    const parts = await txRepo.find({ where: { splitGroupId: group }, order: { splitIndex: 'ASC' } });
    expect(parts.map(part => part.paymentPurpose)).toEqual([
      'ACME Stor: Wireless Buds',
      'ACME Stor: Cable',
    ]);
    expect(parts.map(part => part.counterpartyName)).toEqual(['ACME Store', 'Filed Name']);
    await txRepo.update({ splitGroupId: group }, { taxLocked: false });
    await txRepo.delete({ splitGroupId: group });
  });

  it('approves a scan whose row was split in Review without counting the whole on one part (#686)', async () => {
    const scan = await statement({
      fileName: 'scan.jpg',
      parsingDetails: { detectedBy: 'receipt-scan' } as Statement['parsingDetails'],
    });
    const group = randomUUID();
    await row({ statementId: scan, amount: 60, debit: 60, splitGroupId: group, splitIndex: 0, isVerified: false });
    await row({ statementId: scan, amount: 40, debit: 40, splitGroupId: group, splitIndex: 1, isVerified: false });
    const receiptId = await approvedReceipt({
      statementId: scan,
      status: ReceiptStatus.DRAFT,
      parsedData: { date: LAST_MONTH, amount: 100, currency: 'USD', vendor: 'ACME Store' },
    });

    await receipts.approve(receiptId, workspaceId, userId);

    const parts = await txRepo.find({ where: { splitGroupId: group }, order: { splitIndex: 'ASC' } });
    expect(parts.map(part => Number(part.debit))).toEqual([60, 40]);
    expect(parts.every(part => part.isVerified)).toBe(true);
    await txRepo.delete({ splitGroupId: group });
  });

  it("keeps the bank's date and amount on a bank row and takes only the category", async () => {
    const bank = await statement({ bankName: BankName.OTHER });
    const id = await row({ statementId: bank, amount: 50, debit: 50 });
    const receiptId = await approvedReceipt({ source: ReceiptSource.IMAP, transactionId: id });

    // The bank row holds the date and amount: an edit to them is refused (#1804).
    await expect(
      receipts.update(
        receiptId,
        workspaceId,
        { parsedData: { date: MONTH_BEFORE, amount: 99, categoryId: travelId } },
        userId,
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'RECEIPT_ATTACHED_FIGURES_LOCKED' }),
    });
    await receipts.update(receiptId, workspaceId, { parsedData: { categoryId: travelId } }, userId);

    const bankRow = await txRepo.findOneByOrFail({ id });
    expect(String(bankRow.transactionDate).slice(0, 10)).toBe(LAST_MONTH);
    expect(Number(bankRow.debit)).toBe(50);
    expect(bankRow.categoryId).toBe(travelId);
    await txRepo.delete({ id });
  });

  it('leaves a row filed on a tax return as it was filed', async () => {
    const id = await row({ amount: 40, debit: 40, taxLocked: true, taxAmount: 0 });
    const receiptId = await approvedReceipt({ source: ReceiptSource.IMAP, transactionId: id });

    await receipts.update(
      receiptId,
      workspaceId,
      { parsedData: { date: MONTH_BEFORE, amount: 41, categoryId: travelId } },
      userId,
    );

    const filed = await txRepo.findOneByOrFail({ id });
    expect(Number(filed.debit)).toBe(40);
    expect(filed.categoryId).toBe(softwareId);
    expect(String(filed.transactionDate).slice(0, 10)).toBe(LAST_MONTH);
  });
});
