import type { Mock } from 'vitest';
import * as nodeFs from 'node:fs';
import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { IsNull } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  Category,
  Receipt,
  ReceiptProcessingJob,
  Statement,
  ReceiptSource,
  ReceiptStatus,
  Transaction,
} from '../../../../src/entities';
import { ActorType, AuditAction, EntityType } from '../../../../src/entities/audit-event.entity';
import { AuditService } from '../../../../src/modules/audit/audit.service';
import { ReceiptsService } from '../../../../src/modules/receipts/receipts.service';
import { TaxAssignmentService } from '../../../../src/modules/tax/tax-assignment.service';
import { ReceiptProcessorService } from '../../../../src/modules/receipts/services/receipt-processor.service';
import { TransactionDeleteService } from '../../../../src/modules/transactions/services/transaction-delete.service';
import { workspaceCurrencyProvider } from '../../../helpers/workspace-currency-stub';

describe('ReceiptsService', () => {
  let service: ReceiptsService;
  const taxAssignment = { reassess: vi.fn(async () => 1), resolve: vi.fn() };
  const transactionDelete = {
    removeWithEvents: vi.fn(async () => ({
      count: 1,
      auditEventIds: ['audit-1'],
      afterCommit: async () => {},
    })),
    assertRemovable: vi.fn(async () => {}),
    rowsFor: vi.fn(async (ids: string[]) => ids),
  };
  let receiptRepository: {
    query: Mock;
    create: Mock;
    save: Mock;
    findAndCount: Mock;
    findOne: Mock;
    delete: Mock;
    update: Mock;
    manager?: unknown;
  };
  let jobRepository: { create: Mock; save: Mock };
  let transactionRepository: {
    count: Mock;
    createQueryBuilder: Mock;
    create: Mock;
    save: Mock;
    update: Mock;
    findOne: Mock;
    find: Mock;
  };
  let statementRepository: {
    findOne: Mock;
    save: Mock;
    remove: Mock;
    update: Mock;
  };
  let categoryRepository: { find: Mock; findOne: Mock };
  let processorService: { processReceipt: Mock };
  let mockEventEmitter: { emit: Mock; emitAsync: Mock };
  let auditService: { createEvent: Mock; createBatchEvents: Mock };

  beforeEach(async () => {
    receiptRepository = {
      query: vi.fn().mockResolvedValue([{ hidden: false }]),
      create: vi.fn().mockImplementation(payload => payload),
      save: vi.fn().mockImplementation(async payload => ({ id: 'receipt-1', ...payload })),
      findAndCount: vi.fn().mockResolvedValue([[{ id: 'receipt-1' }], 1]),
      findOne: vi.fn().mockResolvedValue({
        id: 'receipt-1',
        status: ReceiptStatus.DRAFT,
        source: ReceiptSource.UPLOAD,
      }),
      delete: vi.fn().mockResolvedValue({ affected: 1 }),
      update: vi.fn().mockResolvedValue({ affected: 1 }),
    };

    jobRepository = {
      create: vi.fn().mockImplementation(payload => payload),
      save: vi.fn().mockImplementation(async payload => ({ id: 'job-1', ...payload })),
    };

    transactionRepository = {
      count: vi.fn().mockResolvedValue(0),
      // assertRowsRemovable: no locked loan interest carried by the rows. An approve
      // with no row picked looks for a match (getMany): none here.
      createQueryBuilder: vi.fn(() => {
        const qb = {
          setFindOptions: () => qb,
          innerJoin: () => qb,
          leftJoin: () => qb,
          where: () => qb,
          andWhere: () => qb,
          getCount: async () => 0,
          getMany: async () => [],
          // An attach asks whether the row is counted in spending.
          getExists: async () => true,
        };
        return qb;
      }),
      create: vi.fn().mockImplementation(payload => payload),
      save: vi.fn().mockImplementation(async payload => ({ id: 'tx-1', ...payload })),
      update: vi.fn().mockResolvedValue({ affected: 1 }),
      findOne: vi.fn().mockResolvedValue(null),
      // assertRepaymentsUnlocked: no rows, so no repayment of them to check.
      find: vi.fn().mockResolvedValue([]),
    };
    // approveOnce runs inside a DB transaction; the fake manager hands back the same mocks.
    // Categories are looked up through it too; every one the tests name is the workspace's.
    Object.assign(receiptRepository, {
      manager: {
        // A delete runs its steps here too, and its scan statement is trashed through it.
        transaction: vi.fn(async (work: (manager: unknown) => unknown) => {
          const manager = {
            getRepository: (entity: unknown) =>
              entity === Receipt
                ? receiptRepository
                : entity === Category
                  ? categoryRepository
                  : entity === Statement
                    ? statementRepository
                    : transactionRepository,
            transaction: async (inner: (manager: unknown) => unknown) => inner(manager),
          };
          return work(manager);
        }),
        getRepository: () => categoryRepository,
      },
    });

    statementRepository = {
      findOne: vi.fn().mockResolvedValue(null),
      save: vi.fn().mockImplementation(async payload => payload),
      remove: vi.fn().mockResolvedValue(undefined),
      update: vi.fn().mockResolvedValue({ affected: 1 }),
    };
    // Trashing a scan's statement sets its rows aside in a transaction: none have copies here.
    const statementManager = {
      query: vi.fn(async () => []),
      transaction: vi.fn(async (work: (manager: unknown) => unknown) => work(statementManager)),
      save: (entity: unknown) => statementRepository.save(entity),
      getRepository: () => statementRepository,
    };
    statementRepository.manager = statementManager;
    // An edit finds a draft scan's row through the transaction repository's manager.
    Object.assign(transactionRepository, {
      manager: {
        getRepository: (entity: unknown) =>
          entity === Statement
            ? statementRepository
            : entity === Category
              ? categoryRepository
              : transactionRepository,
      },
    });

    categoryRepository = {
      find: vi.fn().mockResolvedValue([]),
      findOne: vi.fn().mockResolvedValue(null),
      countBy: vi.fn(async ({ id }: any) => id.value.length),
    };

    processorService = {
      processReceipt: vi.fn().mockResolvedValue(undefined),
    };

    auditService = {
      createEvent: vi.fn().mockResolvedValue({}),
      createBatchEvents: vi.fn().mockResolvedValue({ batchId: 'batch-1', events: [] }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReceiptsService,
        workspaceCurrencyProvider(),
        { provide: getRepositoryToken(Receipt), useValue: receiptRepository },
        { provide: getRepositoryToken(ReceiptProcessingJob), useValue: jobRepository },
        { provide: getRepositoryToken(Transaction), useValue: transactionRepository },
        { provide: getRepositoryToken(Statement), useValue: statementRepository },
        { provide: getRepositoryToken(Category), useValue: categoryRepository },
        { provide: ReceiptProcessorService, useValue: processorService },
        { provide: TransactionDeleteService, useValue: transactionDelete },
        { provide: AuditService, useValue: auditService },
        { provide: TaxAssignmentService, useValue: taxAssignment },
        {
          provide: EventEmitter2,
          useValue: (mockEventEmitter = { emit: vi.fn(), emitAsync: vi.fn().mockResolvedValue([]) }),
        },
      ],
    }).compile();

    service = module.get(ReceiptsService);
  });

  it('says whether the transaction a receipt documents is split', async () => {
    receiptRepository.findOne.mockResolvedValueOnce({ id: 'receipt-1', transactionId: 'tx-1' });
    transactionRepository.findOne.mockResolvedValueOnce({ id: 'tx-1', splitGroupId: 'group-1' });

    const split = await service.findOne('receipt-1', 'workspace-1');

    expect(split?.transactionSplit).toBe(true);
    expect(transactionRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'tx-1', workspaceId: 'workspace-1' } }),
    );

    receiptRepository.findOne.mockResolvedValueOnce({ id: 'receipt-2', transactionId: null });
    expect((await service.findOne('receipt-2', 'workspace-1'))?.transactionSplit).toBe(false);
  });

  it('creates upload receipt, creates a processing job, and processes it', async () => {
    const result = await service.createFromUpload({
      userId: 'user-1',
      workspaceId: 'workspace-1',
      files: [
        {
          originalname: 'receipt.jpg',
          filename: 'stored.jpg',
          path: '/tmp/stored.jpg',
          mimetype: 'image/jpeg',
          size: 123,
        } as Express.Multer.File,
      ],
      language: 'eng',
    });

    expect(receiptRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        workspaceId: 'workspace-1',
        source: ReceiptSource.UPLOAD,
        status: ReceiptStatus.NEW,
        language: 'eng',
      }),
    );
    expect(jobRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        receiptId: 'receipt-1',
      }),
    );
    expect(processorService.processReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        receiptId: 'receipt-1',
        payload: expect.objectContaining({ historyId: 'eng' }),
      }),
    );
    expect(result).toMatchObject({ id: 'receipt-1', status: ReceiptStatus.DRAFT });
  });

  it('creates scan receipt and processes it', async () => {
    const result = await service.createFromScan({
      userId: 'user-1',
      workspaceId: 'workspace-1',
      file: {
        originalname: 'scan.jpg',
        filename: 'scan-stored.jpg',
        path: '/tmp/scan-stored.jpg',
        mimetype: 'image/jpeg',
        size: 321,
      } as Express.Multer.File,
      language: 'auto',
    });

    expect(receiptRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ source: ReceiptSource.SCAN }),
    );
    expect(processorService.processReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ integrationId: 'manual-scan', historyId: 'auto' }),
      }),
    );
    expect(result).toMatchObject({ id: 'receipt-1' });
  });

  it('keeps the device point sent with a scan in receipt metadata', async () => {
    await service.createFromScan({
      userId: 'user-1',
      workspaceId: 'workspace-1',
      file: {
        originalname: 'scan.jpg',
        filename: 'scan-stored.jpg',
        path: '/tmp/scan-stored.jpg',
        mimetype: 'image/jpeg',
        size: 321,
      } as Express.Multer.File,
      captureLocation: { lat: 43.2383, lng: 76.9453, accuracyM: 12 },
    });

    expect(receiptRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          captureLocation: {
            lat: 43.2383,
            lng: 76.9453,
            accuracyM: 12,
            source: 'device',
            capturedAt: expect.any(String),
          },
        }),
      }),
    );
  });

  it('lists receipts by workspace with filters', async () => {
    const result = await service.findAll('workspace-1', {
      page: 2,
      limit: 10,
      source: ReceiptSource.SCAN,
      status: ReceiptStatus.NEEDS_REVIEW,
    }, null);

    expect(receiptRepository.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workspaceId: 'workspace-1',
          source: ReceiptSource.SCAN,
          status: ReceiptStatus.NEEDS_REVIEW,
        }),
        skip: 10,
        take: 10,
      }),
    );
    expect(result).toEqual({
      data: [{ id: 'receipt-1', category: null }],
      total: 1,
      page: 2,
      limit: 10,
    });
  });

  it('finds the receipt behind a scan’s statement', async () => {
    await service.findAll('workspace-1', { statementId: 'statement-1', limit: 1 }, null);

    expect(receiptRepository.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ workspaceId: 'workspace-1', statementId: 'statement-1' }),
        take: 1,
      }),
    );
  });

  it('resolves the picked category name for listed receipts', async () => {
    receiptRepository.findAndCount.mockResolvedValue([
      [{ id: 'receipt-1', parsedData: { categoryId: 'cat-1' } }],
      1,
    ]);
    categoryRepository.find.mockResolvedValue([{ id: 'cat-1', name: 'Interest income' }]);

    const result = await service.findAll('workspace-1', {}, null);

    expect(result.data[0]).toMatchObject({
      id: 'receipt-1',
      category: { id: 'cat-1', name: 'Interest income' },
    });
  });

  it('propagates a picked category to the linked statement and its scan transaction', async () => {
    receiptRepository.findOne.mockResolvedValue({
      id: 'receipt-1',
      workspaceId: 'workspace-1',
      statementId: 'statement-1',
      parsedData: { vendor: 'Lidl' },
    });
    categoryRepository.findOne.mockResolvedValue({ id: 'cat-1' });
    statementRepository.findOne.mockResolvedValue({
      id: 'statement-1',
      parsingDetails: { detectedBy: 'receipt-scan' },
    });

    await service.update(
      'receipt-1',
      'workspace-1',
      { parsedData: { categoryId: 'cat-1' } },
      'user-1',
    );

    expect(statementRepository.update).toHaveBeenCalledWith(
      { id: 'statement-1', workspaceId: 'workspace-1' },
      { categoryId: 'cat-1' },
    );
    // The person picked it, so it is recorded as theirs and teaches the payee.
    // Rows on a filed tax return keep the category they were filed under.
    expect(transactionRepository.update).toHaveBeenCalledWith(
      {
        statementId: 'statement-1',
        workspaceId: 'workspace-1',
        taxLocked: false,
        splitGroupId: IsNull(),
      },
      { categoryId: 'cat-1', categorySource: 'manual', categoryReason: null },
    );
  });

  it('never takes the category source from the client', async () => {
    receiptRepository.findOne.mockResolvedValue({
      id: 'receipt-1',
      workspaceId: 'workspace-1',
      statementId: null,
      parsedData: { vendor: 'Lidl' },
    });

    const saved = await service.update('receipt-1', 'workspace-1', {
      parsedData: { vendor: 'Lidl GmbH', categorySource: 'rule', categoryReason: 'forged' },
    });

    expect(saved?.parsedData).toEqual({ vendor: 'Lidl GmbH' });
  });

  it('leaves transactions of a parsed bank statement alone', async () => {
    receiptRepository.findOne.mockResolvedValue({
      id: 'receipt-1',
      workspaceId: 'workspace-1',
      statementId: 'statement-1',
      parsedData: { vendor: 'Lidl' },
    });
    categoryRepository.findOne.mockResolvedValue({ id: 'cat-1' });
    statementRepository.findOne.mockResolvedValue({
      id: 'statement-1',
      parsingDetails: { detectedBy: 'kaspi-parser' },
    });

    await service.update('receipt-1', 'workspace-1', { parsedData: { categoryId: 'cat-1' } });

    expect(statementRepository.update).toHaveBeenCalled();
    expect(transactionRepository.update).not.toHaveBeenCalled();
  });

  it('leaves the statement alone when the receipt has no category', async () => {
    receiptRepository.findOne.mockResolvedValue({
      id: 'receipt-1',
      workspaceId: 'workspace-1',
      statementId: 'statement-1',
      parsedData: {},
    });

    await service.update('receipt-1', 'workspace-1', { parsedData: { vendor: 'Lidl' } });

    expect(statementRepository.update).not.toHaveBeenCalled();
  });

  it('approves receipt and creates transaction', async () => {
    const receipt = {
      id: 'receipt-approve-1',
      workspaceId: 'workspace-1',
      status: ReceiptStatus.DRAFT,
      parsedData: {
        amount: 99.5,
        currency: 'EUR',
        vendor: 'Lidl',
        date: '2026-03-20',
        categoryId: 'cat-1',
        transactionType: 'expense',
      },
      subject: 'receipt.jpg',
      transactionId: null,
    } as unknown as Receipt;

    receiptRepository.findOne.mockResolvedValue(receipt);

    const result = await service.approve('receipt-approve-1', 'workspace-1', 'user-1');

    expect(transactionRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'workspace-1',
        amount: 99.5,
        currency: 'EUR',
        counterpartyName: 'Lidl',
      }),
    );
    expect(receiptRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        status: ReceiptStatus.APPROVED,
        transactionId: 'tx-1',
      }),
    );
    expect(result).toMatchObject({ transaction: { id: 'tx-1' } });
    expect(mockEventEmitter.emitAsync).toHaveBeenCalledWith(
      'receipt.approved',
      expect.objectContaining({ receiptId: expect.any(String), mode: 'created' }),
    );
    expect(mockEventEmitter.emit).toHaveBeenCalledWith(
      'transaction.created',
      expect.objectContaining({
        transactionId: 'tx-1',
        workspaceId: 'workspace-1',
        source: 'receipt_approval',
      }),
    );
    // A new row is announced as created; there is no existing row to post.
    expect(mockEventEmitter.emit).not.toHaveBeenCalledWith('transactions.posted', expect.anything());
  });

  it('announces a receipt attached to its bank row, but no new transaction', async () => {
    receiptRepository.findOne.mockResolvedValue({
      id: 'receipt-attach',
      workspaceId: 'workspace-1',
      status: ReceiptStatus.DRAFT,
      parsedData: { amount: 20, currency: 'EUR', vendor: 'Rewe', date: '2026-03-21' },
      subject: 'receipt.jpg',
      transactionId: null,
    });
    transactionRepository.findOne.mockResolvedValue({ id: 'bank-row', workspaceId: 'workspace-1' });

    await service.approve('receipt-attach', 'workspace-1', 'user-1', { attachTo: 'bank-row' });

    expect(mockEventEmitter.emitAsync).toHaveBeenCalledWith(
      'receipt.approved',
      expect.objectContaining({
        receiptId: 'receipt-attach',
        transactionId: 'bank-row',
        mode: 'attached_to_bank_row',
      }),
    );
    // The bank row is confirmed now: it counts, as one approved in Review does (#663).
    expect(mockEventEmitter.emit).toHaveBeenCalledWith('transactions.posted', {
      workspaceId: 'workspace-1',
      transactionIds: ['bank-row'],
    });
    expect(mockEventEmitter.emit).not.toHaveBeenCalledWith('transaction.created', expect.anything());
    // The bank row took the receipt's category with update(): its tax is looked at again.
    expect(taxAssignment.reassess).toHaveBeenCalledWith('workspace-1', { ids: ['bank-row'] });
  });

  it('does not announce a bank row again that counted before the receipt (#663)', async () => {
    receiptRepository.findOne.mockResolvedValue({
      id: 'receipt-attach',
      workspaceId: 'workspace-1',
      status: ReceiptStatus.DRAFT,
      parsedData: { amount: 20, currency: 'EUR', vendor: 'ACME Store', date: '2026-03-21' },
      subject: 'receipt.jpg',
      transactionId: null,
    });
    transactionRepository.findOne.mockResolvedValue({
      id: 'bank-row',
      workspaceId: 'workspace-1',
      isVerified: true,
    });

    await service.approve('receipt-attach', 'workspace-1', 'user-1', { attachTo: 'bank-row' });

    expect(mockEventEmitter.emit).not.toHaveBeenCalledWith('transactions.posted', expect.anything());
  });

  // Every income and spending figure sums debit and credit: a row with only an
  // amount counts as zero everywhere.
  it.each([
    ['an expense', 'expense', 99.5, { debit: 99.5, credit: null }],
    ['an income', 'income', 99.5, { debit: null, credit: 99.5 }],
    ['an amount read as text', 'expense', '12.30', { debit: 12.3, credit: null }],
  ])('books %s on its side of the ledger', async (_name, transactionType, amount, sides) => {
    receiptRepository.findOne.mockResolvedValue({
      id: `receipt-${transactionType}`,
      workspaceId: 'workspace-1',
      status: ReceiptStatus.DRAFT,
      parsedData: { amount, currency: 'EUR', vendor: 'Lidl', date: '2026-03-20', transactionType },
      transactionId: null,
    });

    await service.approve(`receipt-${transactionType}`, 'workspace-1', 'user-1');

    expect(transactionRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ ...sides, amount: Math.abs(Number(amount)) }),
    );
  });

  it('refuses to book a transaction for a receipt without a date', async () => {
    receiptRepository.findOne.mockResolvedValue({
      id: 'receipt-dateless',
      workspaceId: 'workspace-1',
      status: ReceiptStatus.DRAFT,
      parsedData: { amount: 24.99, currency: 'USD', vendor: 'Captions' },
      transactionId: null,
    });

    await expect(service.approve('receipt-dateless', 'workspace-1', 'user-1')).rejects.toThrow(
      BadRequestException,
    );
    expect(transactionRepository.save).not.toHaveBeenCalled();
    expect(receiptRepository.save).not.toHaveBeenCalled();
  });

  it('approving an approved receipt again returns its transaction instead of booking a second', async () => {
    const receipt = {
      id: 'receipt-approved',
      workspaceId: 'workspace-1',
      status: ReceiptStatus.APPROVED,
      parsedData: { amount: 12, currency: 'EUR', vendor: 'Lidl', date: '2026-03-20' },
      subject: 'receipt.jpg',
      transactionId: 'tx-existing',
    } as unknown as Receipt;
    receiptRepository.findOne.mockResolvedValue(receipt);
    transactionRepository.findOne.mockResolvedValue({ id: 'tx-existing' });

    const result = await service.approve('receipt-approved', 'workspace-1', 'user-1');

    expect(result).toMatchObject({ transaction: { id: 'tx-existing' } });
    expect(transactionRepository.save).not.toHaveBeenCalled();
    expect(mockEventEmitter.emitAsync).not.toHaveBeenCalled();
  });

  it('locks the receipt row while approving', async () => {
    receiptRepository.findOne.mockResolvedValue({
      id: 'receipt-lock',
      workspaceId: 'workspace-1',
      parsedData: { amount: 5, date: '2026-03-20' },
      transactionId: null,
    });

    await service.approve('receipt-lock', 'workspace-1', 'user-1');

    expect(receiptRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );
  });

  it('bulk approve skips creating a transaction for an already approved receipt', async () => {
    const approved = {
      id: 'receipt-approved',
      workspaceId: 'workspace-1',
      status: ReceiptStatus.APPROVED,
      parsedData: { amount: 12, currency: 'EUR', vendor: 'Lidl', date: '2026-03-20' },
      subject: 'receipt.jpg',
      transactionId: 'tx-existing',
    } as unknown as Receipt;
    receiptRepository.findOne.mockResolvedValue(approved);
    transactionRepository.findOne.mockResolvedValue({ id: 'tx-existing' });

    const result = await service.bulkApprove(['receipt-approved'], 'workspace-1', 'user-1');

    expect(result).toEqual({ approved: 1, failed: 0, errors: [] });
    expect(transactionRepository.save).not.toHaveBeenCalled();
  });

  it('bulk approves receipts and reports missing items', async () => {
    const firstReceipt = {
      id: 'receipt-1',
      workspaceId: 'workspace-1',
      status: ReceiptStatus.DRAFT,
      parsedData: {
        amount: 15.5,
        currency: 'EUR',
        vendor: 'Lidl',
        date: '2026-03-20',
      },
      subject: 'receipt-1.jpg',
    } as unknown as Receipt;

    receiptRepository.findOne.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === 'receipt-1' ? firstReceipt : null,
    );

    const result = await service.bulkApprove(['receipt-1', 'missing-receipt'], 'workspace-1', 'user-1');

    expect(result).toEqual({
      approved: 1,
      failed: 1,
      errors: [{ receiptId: 'missing-receipt', error: 'Receipt not found' }],
    });
    expect(transactionRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'workspace-1',
        amount: 15.5,
        currency: 'EUR',
        counterpartyName: 'Lidl',
      }),
    );
  });

  it('trashes the receipt by id and workspace, and deletes it for good only on request', async () => {
    await service.delete('receipt-1', 'workspace-1', 'user-1');

    expect(receiptRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'receipt-1', workspaceId: 'workspace-1' }),
      expect.objectContaining({ deletedAt: expect.any(Date), trashedExpenseAuditIds: null }),
    );
    expect(receiptRepository.delete).not.toHaveBeenCalled();

    await service.delete('receipt-1', 'workspace-1', 'user-1', { permanent: true });

    expect(receiptRepository.delete).toHaveBeenCalledWith({
      id: 'receipt-1',
      workspaceId: 'workspace-1',
    });
  });

  it('cascades scan receipt deletion to linked statement and attached files', async () => {
    const unlinkSpy = vi.spyOn(nodeFs.promises, 'unlink').mockResolvedValue(undefined);
    receiptRepository.findOne.mockResolvedValue({
      id: 'receipt-scan-1',
      workspaceId: 'workspace-1',
      source: ReceiptSource.SCAN,
      statementId: 'statement-scan-1',
      attachmentPaths: ['/tmp/receipt-scan.jpg'],
    } as unknown as Receipt);
    statementRepository.findOne.mockResolvedValue({
      id: 'statement-scan-1',
      workspaceId: 'workspace-1',
      filePath: '/tmp/receipt-scan.jpg',
      deletedAt: null,
    } as unknown as Statement);

    await service.delete('receipt-scan-1', 'workspace-1', 'user-1');

    expect(unlinkSpy).not.toHaveBeenCalled();
    // Only the trash state is written: nothing else of the statement is saved back.
    expect(statementRepository.update).toHaveBeenCalledWith(
      { id: 'statement-scan-1', workspaceId: 'workspace-1' },
      { deletedAt: expect.any(Date) },
    );
    expect(receiptRepository.delete).not.toHaveBeenCalled();
    expect(receiptRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'receipt-scan-1', workspaceId: 'workspace-1' }),
      expect.objectContaining({ deletedAt: expect.any(Date) }),
    );
  });

  it('deletes the expense approval booked with the receipt, not a row it was attached to', async () => {
    transactionDelete.removeWithEvents.mockClear();
    receiptRepository.findOne.mockResolvedValueOnce({
      id: 'receipt-mail-1',
      workspaceId: 'workspace-1',
      source: ReceiptSource.IMAP,
      statementId: null,
      transactionId: 'tx-booked',
      createdTransaction: true,
    } as unknown as Receipt);
    transactionRepository.findOne.mockResolvedValueOnce({
      id: 'tx-booked',
      statementId: null,
      splitGroupId: null,
    });

    await service.delete('receipt-mail-1', 'workspace-1', 'user-1');

    expect(transactionDelete.removeWithEvents).toHaveBeenCalledWith(
      ['tx-booked'],
      'workspace-1',
      'user-1',
      expect.anything(),
      ['tx-booked'],
      // The receipt going to the trash keeps its approval for its restore (#1800).
      'receipt-mail-1',
    );
    expect(receiptRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'receipt-mail-1', workspaceId: 'workspace-1' }),
      expect.objectContaining({ trashedExpenseAuditIds: ['audit-1'] }),
    );

    transactionDelete.removeWithEvents.mockClear();
    receiptRepository.findOne.mockResolvedValueOnce({
      id: 'receipt-mail-2',
      workspaceId: 'workspace-1',
      source: ReceiptSource.IMAP,
      statementId: null,
      transactionId: 'tx-bank',
      createdTransaction: false,
    } as unknown as Receipt);

    await service.delete('receipt-mail-2', 'workspace-1', 'user-1', { withExpense: true });

    expect(transactionDelete.removeWithEvents).not.toHaveBeenCalled();
    expect(receiptRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'receipt-mail-2' }),
      expect.objectContaining({ trashedExpenseAuditIds: null }),
    );
  });

  it('refuses to delete a scan whose row a filed return holds, and keeps it', async () => {
    receiptRepository.findOne.mockResolvedValue({
      id: 'receipt-scan-1',
      workspaceId: 'workspace-1',
      source: ReceiptSource.SCAN,
      statementId: 'statement-scan-1',
      attachmentPaths: [],
    } as unknown as Receipt);
    statementRepository.findOne.mockResolvedValue({
      id: 'statement-scan-1',
      workspaceId: 'workspace-1',
      deletedAt: null,
    } as unknown as Statement);
    transactionRepository.count.mockResolvedValue(1);

    await expect(service.delete('receipt-scan-1', 'workspace-1', 'user-1')).rejects.toMatchObject({
      status: 409,
    });

    expect(transactionRepository.count).toHaveBeenCalledWith({
      where: { statementId: 'statement-scan-1', workspaceId: 'workspace-1', taxLocked: true },
    });
    expect(statementRepository.save).not.toHaveBeenCalled();
    expect(receiptRepository.delete).not.toHaveBeenCalled();
  });

  describe('audit', () => {
    const file = {
      originalname: 'receipt.jpg',
      filename: 'stored.jpg',
      mimetype: 'image/jpeg',
      size: 10,
      path: '/tmp/stored.jpg',
    } as Express.Multer.File;

    it('logs an uploaded receipt as a CREATE in its workspace', async () => {
      await service.createFromUpload({ userId: 'user-1', workspaceId: 'workspace-1', files: [file] });

      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'workspace-1',
          actorType: ActorType.USER,
          actorId: 'user-1',
          entityType: EntityType.RECEIPT,
          entityId: 'receipt-1',
          action: AuditAction.CREATE,
          diff: { before: null, after: expect.objectContaining({ status: ReceiptStatus.DRAFT }) },
        }),
      );
    });

    it('logs a scanned receipt once, as the receipt itself', async () => {
      receiptRepository.findOne.mockResolvedValue({
        id: 'receipt-1',
        source: ReceiptSource.SCAN,
        status: ReceiptStatus.NEW,
        subject: 'scan.jpg',
        statementId: 'statement-1',
        attachmentPaths: ['/tmp/stored.jpg'],
      });

      await service.createFromScan({ userId: 'user-1', workspaceId: 'workspace-1', file });

      expect(auditService.createEvent).toHaveBeenCalledTimes(1);
      const event = auditService.createEvent.mock.calls[0][0];
      expect(event).toMatchObject({
        entityType: EntityType.RECEIPT,
        action: AuditAction.CREATE,
        meta: { source: ReceiptSource.SCAN, fileName: 'scan.jpg' },
      });
      // No file paths or binary data end up in the log.
      expect(JSON.stringify(event)).not.toContain('/tmp/stored.jpg');
    });

    it('logs an edit with only the changed fields before and after', async () => {
      receiptRepository.findOne.mockResolvedValue({
        id: 'receipt-1',
        status: ReceiptStatus.DRAFT,
        parsedData: { vendor: 'Aldi', amount: 5 },
      });

      await service.update(
        'receipt-1',
        'workspace-1',
        { status: ReceiptStatus.REVIEWED, parsedData: { vendor: 'Lidl' } },
        'user-1',
      );

      expect(auditService.createEvent).toHaveBeenCalledWith({
        workspaceId: 'workspace-1',
        actorType: ActorType.USER,
        actorId: 'user-1',
        entityType: EntityType.RECEIPT,
        entityId: 'receipt-1',
        action: AuditAction.UPDATE,
        diff: {
          before: { status: ReceiptStatus.DRAFT, parsedData: { vendor: 'Aldi' } },
          after: { status: ReceiptStatus.REVIEWED, parsedData: { vendor: 'Lidl' } },
        },
      });
    });

    it('does not log the internal update without a user', async () => {
      await service.update('receipt-1', 'workspace-1', { statementId: 'statement-1' });

      expect(auditService.createEvent).not.toHaveBeenCalled();
    });

    it('logs an approval that booked a transaction, but not a repeated one', async () => {
      receiptRepository.findOne.mockResolvedValue({
        id: 'receipt-1',
        workspaceId: 'workspace-1',
        status: ReceiptStatus.REVIEWED,
        parsedData: { amount: 5, date: '2026-03-20' },
        transactionId: null,
      });

      await service.approve('receipt-1', 'workspace-1', 'user-1');

      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'workspace-1',
          entityType: EntityType.RECEIPT,
          entityId: 'receipt-1',
          action: AuditAction.UPDATE,
          diff: {
            before: { status: ReceiptStatus.REVIEWED, transactionId: null },
            after: { status: ReceiptStatus.APPROVED, transactionId: 'tx-1' },
          },
          meta: { approved: true },
        }),
      );

      auditService.createEvent.mockClear();
      transactionRepository.findOne.mockResolvedValue({ id: 'tx-1' });
      await service.approve('receipt-1', 'workspace-1', 'user-1');
      expect(auditService.createEvent).not.toHaveBeenCalled();
    });

    it('logs a bulk approval as one batch of the receipts actually approved', async () => {
      receiptRepository.findOne.mockImplementation(async ({ where }: { where: { id: string } }) =>
        where.id === 'missing'
          ? null
          : {
              id: where.id,
              workspaceId: 'workspace-1',
              status: ReceiptStatus.DRAFT,
              parsedData: { amount: 5, date: '2026-03-20' },
              transactionId: null,
            },
      );

      await service.bulkApprove(['receipt-1', 'missing', 'receipt-2'], 'workspace-1', 'user-1');

      expect(auditService.createBatchEvents).toHaveBeenCalledTimes(1);
      const [events, batchId] = auditService.createBatchEvents.mock.calls[0];
      expect(batchId).toEqual(expect.any(String));
      expect(events.map((event: { entityId: string }) => event.entityId)).toEqual([
        'receipt-1',
        'receipt-2',
      ]);
      expect(events[0]).toMatchObject({
        workspaceId: 'workspace-1',
        actorId: 'user-1',
        action: AuditAction.UPDATE,
        meta: { approved: true },
      });
    });

    it('logs a deletion with the receipt snapshot', async () => {
      receiptRepository.findOne.mockResolvedValue({
        id: 'receipt-1',
        workspaceId: 'workspace-1',
        status: ReceiptStatus.DRAFT,
        source: ReceiptSource.UPLOAD,
        subject: 'receipt.jpg',
        statementId: null,
      });

      await service.delete('receipt-1', 'workspace-1', 'user-1');

      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'workspace-1',
          entityId: 'receipt-1',
          action: AuditAction.DELETE,
          diff: {
            before: expect.objectContaining({ subject: 'receipt.jpg' }),
            after: null,
          },
          meta: { statementId: null, statementDeleted: false, expenseIds: [] },
        }),
      );
    });

    it('does not log deleting a receipt that is not in the workspace', async () => {
      receiptRepository.findOne.mockResolvedValue(null);

      await service.delete('receipt-1', 'workspace-1', 'user-1');

      expect(auditService.createEvent).not.toHaveBeenCalled();
    });

    it('never fails the operation when the audit write fails', async () => {
      auditService.createEvent.mockRejectedValue(new Error('audit down'));
      auditService.createBatchEvents.mockRejectedValue(new Error('audit down'));
      receiptRepository.findOne.mockResolvedValue({
        id: 'receipt-1',
        workspaceId: 'workspace-1',
        status: ReceiptStatus.DRAFT,
        parsedData: { amount: 5, date: '2026-03-20' },
        transactionId: null,
      });

      await expect(
        service.update('receipt-1', 'workspace-1', { status: ReceiptStatus.REVIEWED }, 'user-1'),
      ).resolves.toMatchObject({ id: 'receipt-1' });
      await expect(service.bulkApprove(['receipt-1'], 'workspace-1', 'user-1')).resolves.toEqual({
        approved: 1,
        failed: 0,
        errors: [],
      });
      await expect(service.delete('receipt-1', 'workspace-1', 'user-1')).resolves.toEqual({
        success: true,
        expenseDeleted: false,
      });
    });
  });
});
