/**
 * Integration test — a deleted receipt goes to the trash (#649, step 1).
 *
 * Delete keeps what it did (the expense goes through the transactions' own
 * undoable delete, the scan's statement is trashed, a filed return or a scoped
 * API key still refuses) but the receipt keeps its row, tags and files:
 * `deleted_at` is set and the audit events of the expense rows are stored on it.
 * Every read skips a trashed receipt: one test per reader, on real Postgres.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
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
  Goal,
  GoalContribution,
  Notification,
  Receipt,
  ReceiptSource,
  ReceiptStatus,
  Statement,
  Tag,
  Transaction,
  TransactionType,
  User,
  Workspace,
} from '../../src/entities';
import { AuditService } from '../../src/modules/audit/audit.service';
import { TransactionsSource } from '../../src/modules/custom-tables/sources/transactions.source';
import { GoalTransactionLinkService } from '../../src/modules/goals/goal-transaction-link.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { ReceiptDocumentsService } from '../../src/modules/receipts/services/receipt-documents.service';
import { ReceiptDuplicateService } from '../../src/modules/receipts/services/receipt-duplicate.service';
import { ReceiptMatchService } from '../../src/modules/receipts/services/receipt-match.service';
import { ReceiptProcessorService } from '../../src/modules/receipts/services/receipt-processor.service';
import { ReceiptsService } from '../../src/modules/receipts/receipts.service';
import { SpendFlowService } from '../../src/modules/reports/spend-flow.service';
import { TagsService } from '../../src/modules/tags/tags.service';
import { TransactionDeleteService } from '../../src/modules/transactions/services/transaction-delete.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_receipt_trash_${process.pid}`;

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

describe('receipt trash: delete keeps the row, every read skips it (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let receiptRepo: Repository<Receipt>;
  let receipts: ReceiptsService;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let userId: string;
  let scratchDir: string;
  let auditCounter = 0;
  const audit = {
    createEvent: vi.fn(async () => ({ id: `00000000-0000-4000-8000-${String(++auditCounter).padStart(12, '0')}` })),
    createBatchEvents: vi.fn(),
  };

  const row = async (fields: Partial<Transaction> = {}) =>
    (
      await txRepo.save(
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
          isVerified: true,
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
          status: ReceiptStatus.PARSED,
          parsedData: {
            date: DAY,
            amount: AMOUNT,
            currency: 'EUR',
            vendor: 'ACME Store',
            transactionType: 'expense',
          },
          ...fields,
        }),
      )
    ).id;

  /** Puts a receipt in the trash the way the delete does, without the rest of it. */
  const trash = (id: string) => receiptRepo.update({ id }, { deletedAt: new Date() });

  const tagOf = async (receiptId: string, name: string) => {
    const tag = await dataSource.getRepository(Tag).save({ workspaceId, name, color: '#888888' });
    await dataSource.query(`INSERT INTO receipt_tags (receipt_id, tag_id) VALUES ($1, $2)`, [
      receiptId,
      tag.id,
    ]);
    return tag.id;
  };

  beforeAll(async () => {
    scratchDir = mkdtempSync(path.join(tmpdir(), 'receipt-trash-'));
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
  });

  afterAll(async () => {
    await dataSource?.destroy();
    await onServer(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
  });

  describe('delete', () => {
    it('trashes the row, stores the expense audit events, keeps tags and files', async () => {
      const file = path.join(scratchDir, 'photo.jpg');
      writeFileSync(file, 'x');
      const id = await receipt({ attachmentPaths: [file] });
      const tagId = await tagOf(id, 'Trip');
      const approved = await receipts.approve(id, workspaceId, userId, { attachTo: null });
      const expenseId = approved?.transaction.id as string;
      audit.createEvent.mockClear();

      await receipts.delete(id, workspaceId, userId);

      const trashed = await receiptRepo.findOneOrFail({ where: { id }, withDeleted: true });
      expect(trashed.deletedAt).toBeInstanceOf(Date);
      expect(trashed.trashedExpenseAuditIds).toHaveLength(1);
      expect(audit.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ entityId: expenseId, action: 'delete', isUndoable: true }),
      // Written in the delete's own transaction.
      expect.anything(),
      );
      expect(await txRepo.findOneBy({ id: expenseId })).toBeNull();
      expect(existsSync(file)).toBe(true);
      expect(trashed.attachmentPaths).toEqual([file]);
      const tags = await dataSource.query(`SELECT tag_id FROM receipt_tags WHERE receipt_id = $1`, [
        id,
      ]);
      expect(tags).toEqual([{ tag_id: tagId }]);
      expect(audit.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          entityType: 'receipt',
          action: 'delete',
          meta: expect.objectContaining({ expenseIds: [expenseId] }),
        }),
      );
    });

    it('stores no audit ids when no expense went', async () => {
      const id = await receipt();
      await receipts.delete(id, workspaceId, userId);
      const trashed = await receiptRepo.findOneOrFail({ where: { id }, withDeleted: true });
      expect(trashed.deletedAt).not.toBeNull();
      expect(trashed.trashedExpenseAuditIds).toBeNull();
    });

    it('deletes for good when asked: row and files go', async () => {
      const file = path.join(scratchDir, 'scan.jpg');
      writeFileSync(file, 'x');
      const id = await receipt({ attachmentPaths: [file] });

      await receipts.delete(id, workspaceId, userId, { permanent: true });

      expect(await receiptRepo.findOne({ where: { id }, withDeleted: true })).toBeNull();
      expect(existsSync(file)).toBe(false);
    });

    it('does not touch another workspace, and a second delete changes nothing', async () => {
      const id = await receipt();

      await receipts.delete(id, otherWorkspaceId, userId);
      expect((await receiptRepo.findOneByOrFail({ id })).deletedAt).toBeNull();

      await receipts.delete(id, workspaceId, userId);
      const first = (await receiptRepo.findOneOrFail({ where: { id }, withDeleted: true }))
        .deletedAt;
      await receipts.delete(id, workspaceId, userId);
      const second = (await receiptRepo.findOneOrFail({ where: { id }, withDeleted: true }))
        .deletedAt;
      expect(second).toEqual(first);
    });

    it('refuses a delete, trashed or permanent, while a restore works on the receipt, and not after it died', async () => {
      const id = await receipt();
      await receipts.delete(id, workspaceId, userId);
      await dataSource.query('UPDATE receipts SET restoring_at = now() WHERE id = $1', [id]);

      await expect(receipts.delete(id, workspaceId, userId)).rejects.toMatchObject({
        status: 409,
        response: { code: 'RECEIPT_RESTORE_IN_PROGRESS' },
      });
      await expect(
        receipts.delete(id, workspaceId, userId, { permanent: true }),
      ).rejects.toMatchObject({ status: 409 });
      expect(await receiptRepo.find({ where: { id }, withDeleted: true })).toHaveLength(1);

      // A claim older than ten minutes is a restore that died: a delete answers as for any
      // trashed receipt (nothing to do), not with a refusal.
      await dataSource.query(
        "UPDATE receipts SET restoring_at = now() - interval '11 minutes' WHERE id = $1",
        [id],
      );
      await expect(receipts.delete(id, workspaceId, userId)).resolves.toBeDefined();
    });

    it('still refuses on a filed period, and trashes nothing', async () => {
      const id = await receipt();
      const approved = await receipts.approve(id, workspaceId, userId, { attachTo: null });
      const expenseId = approved?.transaction.id as string;
      await txRepo.update({ id: expenseId }, { taxAmount: 0, taxLocked: true });

      await expect(receipts.delete(id, workspaceId, userId)).rejects.toMatchObject({ status: 409 });

      const kept = await receiptRepo.findOneByOrFail({ id });
      expect(kept.deletedAt).toBeNull();
      expect(await txRepo.findOneBy({ id: expenseId })).not.toBeNull();
    });

    it('still refuses a scoped API key without transaction.delete, and trashes nothing', async () => {
      const id = await receipt();
      const approved = await receipts.approve(id, workspaceId, userId, { attachTo: null });
      const expenseId = approved?.transaction.id as string;

      await expect(
        receipts.delete(id, workspaceId, userId, { apiKey: { scopes: ['statement.edit'] } }),
      ).rejects.toMatchObject({ status: 403 });

      expect((await receiptRepo.findOneByOrFail({ id })).deletedAt).toBeNull();
      expect(await txRepo.findOneBy({ id: expenseId })).not.toBeNull();
    });

    it('keeps a trashed receipt\'s message id taken, so a re-delivered e-mail is not imported twice', async () => {
      const messageId = `imap:mail.example.com:INBOX:${randomUUID()}`;
      const id = await receipt({ messageId });
      await trash(id);

      await expect(receipt({ messageId })).rejects.toMatchObject({ code: '23505' });
      expect(await receiptRepo.findOne({ where: { workspaceId, messageId }, withDeleted: true })).not.toBeNull();
      expect(await receiptRepo.findOne({ where: { workspaceId, messageId } })).toBeNull();
    });
  });

  describe('readers skip a trashed receipt', () => {
    it('ReceiptsService.findAll, findOne and getFilePayload', async () => {
      const live = await receipt({ subject: 'Live ACME receipt' });
      const gone = await receipt({ subject: 'Trashed ACME receipt' });
      await trash(gone);

      const listed = await receipts.findAll(workspaceId, { limit: 100 } as never);
      const ids = listed.data.map(item => item.id);
      expect(ids).toContain(live);
      expect(ids).not.toContain(gone);
      expect(listed.total).toBe(listed.data.length);
      expect(await receipts.findOne(gone, workspaceId, null)).toBeNull();
      expect(await receipts.findOne(live, workspaceId, null)).not.toBeNull();
      expect(await receipts.getFilePayload(gone, workspaceId)).toBeNull();
    });

    it('receipt documents (GET /receipts/documents)', async () => {
      const documents = new ReceiptDocumentsService(
        { get: vi.fn(), set: vi.fn(), del: vi.fn() } as never,
        receiptRepo,
        dataSource.getRepository(Category),
        txRepo,
      );
      const live = await receipt({ subject: 'Documents live' });
      const gone = await receipt({ subject: 'Documents trashed' });
      await trash(gone);

      const result = (await documents.list(workspaceId, {
        includeInvalid: true,
        includeLinkedScans: true,
        limit: 100,
      } as never)) as { receipts: Array<{ id: string }> };

      const ids = result.receipts.map(item => item.id);
      expect(ids).toContain(live);
      expect(ids).not.toContain(gone);
    });

    it('receipt documents filtered by category: by its own pick or its expense', async () => {
      const documents = new ReceiptDocumentsService(
        { get: vi.fn(), set: vi.fn(), del: vi.fn() } as never,
        receiptRepo,
        dataSource.getRepository(Category),
        txRepo,
      );
      const { id: categoryId } = await dataSource
        .getRepository(Category)
        .save({ workspaceId, name: 'Services', type: CategoryType.EXPENSE });
      const picked = await receipt({ parsedData: { categoryId } });
      const booked = await receipt({ transactionId: await row({ categoryId }) });
      const other = await receipt();

      const result = (await documents.list(workspaceId, {
        categoryId,
        includeInvalid: true,
        includeLinkedScans: true,
        limit: 100,
      } as never)) as { receipts: Array<{ id: string }> };

      const ids = result.receipts.map(item => item.id);
      expect(ids.sort()).toEqual([picked, booked].sort());
      expect(ids).not.toContain(other);
    });

    it('receipt documents under a chart link: the expense’s period, payee and subcategories', async () => {
      const documents = new ReceiptDocumentsService(
        { get: vi.fn(), set: vi.fn(), del: vi.fn() } as never,
        receiptRepo,
        dataSource.getRepository(Category),
        txRepo,
      );
      const categories = dataSource.getRepository(Category);
      const category = async (name: string, parentId: string | null = null) =>
        (await categories.save({ workspaceId, name, parentId, type: CategoryType.EXPENSE })).id;
      const parent = await category('Household');
      const child = await category('Cleaning', parent);
      const booked = async (fields: Partial<Transaction>, parsedData = {}) =>
        receipt({ transactionId: await row(fields), parsedData });
      const list = async (filter: Record<string, unknown>) => {
        const result = (await documents.list(workspaceId, {
          includeInvalid: true,
          includeLinkedScans: true,
          limit: 100,
          ...filter,
        } as never)) as { receipts: Array<{ id: string }> };
        return result.receipts.map(item => item.id).sort();
      };

      const inMonth = await booked({ categoryId: child, counterpartyName: 'ACME Soap' });
      const earlier = await booked({
        categoryId: child,
        counterpartyName: 'ACME Soap',
        transactionDate: new Date('2026-08-03T00:00:00'),
      });
      const otherPayee = await booked({ categoryId: child, counterpartyName: 'ACME Mops' });
      const later = await booked({
        categoryId: child,
        counterpartyName: 'ACME Soap',
        transactionDate: new Date('2026-12-03T00:00:00'),
      });
      // Picked on the receipt, but nothing booked: no chart counts it.
      const unbooked = await receipt({ parsedData: { categoryId: child } });
      const month = { transactionsFrom: '2026-11-01', transactionsTo: '2026-11-30' };

      expect(await list({ categoryId: parent })).toEqual(
        [inMonth, earlier, otherPayee, later, unbooked].sort(),
      );
      expect(await list({ categoryId: parent, ...month })).toEqual([inMonth, otherPayee].sort());
      expect(await list({ categoryId: child, merchant: ' ACME SOAP ', ...month })).toEqual([
        inMonth,
      ]);
      expect(await list({ merchant: 'acme mops', ...month })).toEqual([otherPayee]);
    });

    it('receipt documents under a chart link: splits, scans and another workspace', async () => {
      const documents = new ReceiptDocumentsService(
        { get: vi.fn(), set: vi.fn(), del: vi.fn() } as never,
        receiptRepo,
        dataSource.getRepository(Category),
        txRepo,
      );
      const month = { transactionsFrom: '2026-11-01', transactionsTo: '2026-11-30' };
      const list = async (filter: Record<string, unknown>) => {
        const result = (await documents.list(workspaceId, {
          includeInvalid: true,
          includeLinkedScans: true,
          limit: 100,
          ...month,
          ...filter,
        } as never)) as { receipts: Array<{ id: string }> };
        return result.receipts.map(item => item.id);
      };
      const scanStatement = async () =>
        (
          await dataSource.getRepository(Statement).save({
            userId,
            workspaceId,
            fileName: 'scan.pdf',
            filePath: 'scan.pdf',
            fileType: FileType.PDF,
            fileSize: 1,
            fileHash: randomUUID(),
            bankName: BankName.OTHER,
            currency: 'EUR',
          })
        ).id;

      // A split receipt still points at its first part only.
      const second = (
        await dataSource
          .getRepository(Category)
          .save({ workspaceId, name: 'Split part', type: CategoryType.EXPENSE })
      ).id;
      const splitGroupId = randomUUID();
      const split = await receipt({ transactionId: await row({ splitGroupId }) });
      await row({ splitGroupId, categoryId: second });
      expect(await list({ categoryId: second })).toEqual([split]);

      // A scan nobody attached elsewhere: its statement holds the expense.
      const statementId = await scanStatement();
      await row({ statementId, counterpartyName: 'ACME Kiosk' });
      const scan = await receipt({ source: ReceiptSource.SCAN, statementId });
      expect(await list({ merchant: 'acme kiosk' })).toEqual([scan]);

      // A scan attached to a bank row: its own row is a discarded duplicate.
      const replacedId = await scanStatement();
      await row({ statementId: replacedId, counterpartyName: 'ACME Bakery', isDuplicate: true });
      const bankRow = await row({
        counterpartyName: 'ACME Bakery Ltd',
        transactionDate: new Date('2026-12-01T00:00:00'),
      });
      await receipt({
        source: ReceiptSource.SCAN,
        statementId: replacedId,
        transactionId: bankRow,
      });
      expect(await list({ merchant: 'acme bakery' })).toEqual([]);

      // An upload books its row at once; no chart counts it until it is approved.
      const draftId = await scanStatement();
      const draftRow = await row({
        statementId: draftId,
        counterpartyName: 'ACME Florist',
        isVerified: false,
      });
      const draft = await receipt({
        source: ReceiptSource.SCAN,
        statementId: draftId,
        transactionId: draftRow,
      });
      expect(await list({ merchant: 'acme florist' })).toEqual([]);
      await txRepo.update({ id: draftRow }, { isVerified: true });
      expect(await list({ merchant: 'acme florist' })).toEqual([draft]);

      // A receipt pointing at another workspace's row brings nothing in.
      await receipt({
        transactionId: await row({
          workspaceId: otherWorkspaceId,
          counterpartyName: 'ACME Foreign',
        }),
      });
      expect(await list({ merchant: 'acme foreign' })).toEqual([]);
    });

    it('duplicate detection does not flag a trashed receipt as the original', async () => {
      const vendor = `Dup Vendor ${randomUUID().slice(0, 8)}`;
      const parsedData = { date: DAY, amount: 77.7, currency: 'EUR', vendor };
      const original = await receipt({ parsedData });
      const incoming = await receiptRepo.findOneByOrFail({ id: await receipt({ parsedData }) });
      const duplicates = new ReceiptDuplicateService(receiptRepo);
      expect((await duplicates.findPotentialDuplicates(incoming)).map(r => r.id)).toContain(
        original,
      );

      await trash(original);

      expect((await duplicates.findPotentialDuplicates(incoming)).map(r => r.id)).not.toContain(
        original,
      );
    });

    it('a bank row only a trashed receipt points at is a match candidate again (raw SQL)', async () => {
      const match = new ReceiptMatchService(txRepo, receiptRepo);
      const bankRow = await row({ amount: 61.5, debit: 61.5, counterpartyName: 'ACME Cafe' });
      const holder = await receipt({ transactionId: bankRow, createdTransaction: false });
      const asking = await receiptRepo.findOneByOrFail({
        id: await receipt({
          parsedData: { date: DAY, amount: 61.5, currency: 'EUR', vendor: 'ACME Cafe' },
        }),
      });
      const found = async () =>
        (await match.candidates(asking, null)).map(entry => entry.candidate.id);

      expect(await found()).not.toContain(bankRow);

      await trash(holder);

      expect(await found()).toContain(bankRow);
    });

    it('tag usage counts and a row\'s tags (raw SQL)', async () => {
      const tags = new TagsService(dataSource.getRepository(Tag));
      const bankRow = await row();
      const id = await receipt({ transactionId: bankRow, createdTransaction: false });
      const tagId = await tagOf(id, `Receipt tag ${randomUUID().slice(0, 6)}`);
      const usage = async () =>
        (await tags.listWithUsage(workspaceId)).find(tag => tag.id === tagId)?.usageCount;
      const linked = async () =>
        (await tags.transactionLinks(workspaceId)).some(
          link => link.transactionId === bankRow && link.tagId === tagId,
        );
      expect(await usage()).toBe(1);
      expect(await linked()).toBe(true);

      await trash(id);

      expect(await usage()).toBe(0);
      expect(await linked()).toBe(false);
    });

    it('custom table "transactions" source: the tags column (raw SQL)', async () => {
      const source = new TransactionsSource(txRepo);
      const bankRow = await row({ counterpartyName: 'ACME Tagged' });
      const id = await receipt({ transactionId: bankRow, createdTransaction: false });
      const name = `Source tag ${randomUUID().slice(0, 6)}`;
      await tagOf(id, name);
      const tagsOf = async () =>
        (await source.fetchRows(workspaceId, {})).find(r => r.values?.counterparty === 'ACME Tagged' || r.values?.payee === 'ACME Tagged');

      expect(JSON.stringify(await tagsOf())).toContain(name);

      await trash(id);

      expect(JSON.stringify(await tagsOf())).not.toContain(name);
    });

    it('notifications about a trashed receipt are hidden (raw SQL)', async () => {
      const service = new NotificationsService(
        dataSource.getRepository(Notification),
        dataSource.getRepository(entityIndex.NotificationPreference),
        dataSource.getRepository(User),
        dataSource.getRepository(entityIndex.WorkspaceMember),
        { emit: vi.fn(), emitAsync: vi.fn() } as never,
        {} as never,
      );
      const id = await receipt();
      await dataSource.getRepository(Notification).save({
        recipientId: userId,
        workspaceId,
        type: 'receipt.approved',
        category: 'workspace_activity',
        title: 'Receipt approved',
        message: 'Your ACME Store receipt was approved',
        entityType: 'receipt',
        entityId: id,
      } as never);
      const shown = async () =>
        (await service.findByRecipient(userId, workspaceId)).items.some(item => item.entityId === id);
      expect(await shown()).toBe(true);

      await trash(id);

      expect(await shown()).toBe(false);
    });

    it('the spend flow "receipt" document type (raw SQL)', async () => {
      const rates = new Proxy({}, { get: () => async () => 1 });
      const flow = new SpendFlowService(
        txRepo,
        dataSource.getRepository(Category),
        dataSource.getRepository(Workspace),
        rates as never,
      );
      const bankRow = await row({ amount: 913, debit: 913, counterpartyName: 'ACME Flow' });
      const id = await receipt({ transactionId: bankRow, createdTransaction: false });
      const total = async () => {
        const result = await flow.getSpendFlow(workspaceId, {
          documentType: 'receipt',
          dateFrom: DAY,
          dateTo: DAY,
        } as never);
        return JSON.stringify(result);
      };
      expect(await total()).toContain('913');

      await trash(id);

      expect(await total()).not.toContain('913');
    });

    it('a goal movement\'s receipt link (entity join)', async () => {
      const goals = dataSource.getRepository(Goal);
      const links = new GoalTransactionLinkService(
        goals,
        dataSource.getRepository(GoalContribution),
        txRepo,
        {} as never,
        {} as never,
        {} as never,
      );
      const bankRow = await row({ counterpartyName: 'ACME Goal' });
      const id = await receipt({ transactionId: bankRow, createdTransaction: false });
      const receiptIdOf = async () =>
        (await links.describe(workspaceId, [{ transactionId: bankRow }])).get(bankRow)?.receiptId;
      expect(await receiptIdOf()).toBe(id);

      await trash(id);

      expect(await receiptIdOf()).toBeNull();
    });

    it('any repository read, count, exists and query builder (the mechanism)', async () => {
      const gone = await receipt({ subject: 'Mechanism trashed' });
      await trash(gone);

      expect(await receiptRepo.findOneBy({ id: gone })).toBeNull();
      expect(await receiptRepo.findBy({ workspaceId, id: gone })).toEqual([]);
      expect(await receiptRepo.countBy({ id: gone })).toBe(0);
      expect(await receiptRepo.existsBy({ id: gone })).toBe(false);
      expect(
        await receiptRepo.createQueryBuilder('r').where('r.id = :gone', { gone }).getCount(),
      ).toBe(0);
      expect(await receiptRepo.countBy({ id: gone }) + (await receiptRepo.find({ where: { id: gone }, withDeleted: true })).length).toBe(1);
    });
  });
});
