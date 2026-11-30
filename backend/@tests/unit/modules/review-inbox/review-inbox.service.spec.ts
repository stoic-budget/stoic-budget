import { NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Receipt } from '../../../../src/entities/receipt.entity';
import { Subscription } from '../../../../src/entities/subscription.entity';
import { Transaction } from '../../../../src/entities/transaction.entity';
import { Statement } from '../../../../src/entities/statement.entity';
import { DuplicateDecision } from '../../../../src/modules/review-inbox/dto/review-inbox.dto';
import { ReviewInboxService } from '../../../../src/modules/review-inbox/review-inbox.service';
import { TransactionsService } from '../../../../src/modules/transactions/transactions.service';

describe('ReviewInboxService', () => {
  let service: ReviewInboxService;
  const transactionRepository: Record<string, unknown> & {
    findOne: ReturnType<typeof vi.fn>;
    findOneBy: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  } = { findOne: vi.fn(), findOneBy: vi.fn(), update: vi.fn(), createQueryBuilder: vi.fn() };
  const transactionsService = { bulkUpdate: vi.fn() };
  const receiptRepository: Record<string, unknown> & {
    find: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  } = {
    count: vi.fn(),
    findAndCount: vi.fn(),
    find: vi.fn(async () => []),
    findOne: vi.fn(async () => null),
    update: vi.fn(),
  };
  // Approving a scan's receipt writes through the manager: the same mocks.
  const fakeManager = {
    getRepository: (entity: unknown) => (entity === Receipt ? receiptRepository : transactionRepository),
    query: vi.fn(async () => []),
    transaction: async (work: (manager: unknown) => unknown) => work(fakeManager),
  };
  receiptRepository.manager = fakeManager;
  transactionRepository.manager = fakeManager;
  const eventEmitter = { emit: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        ReviewInboxService,
        { provide: getRepositoryToken(Transaction), useValue: transactionRepository },
        { provide: getRepositoryToken(Receipt), useValue: receiptRepository },
        { provide: getRepositoryToken(Subscription), useValue: { count: vi.fn(), findAndCount: vi.fn() } },
        { provide: getRepositoryToken(Statement), useValue: { findOne: vi.fn(async () => null) } },
        { provide: TransactionsService, useValue: transactionsService },
        { provide: EventEmitter2, useValue: eventEmitter },
      ],
    }).compile();
    service = module.get(ReviewInboxService);
  });

  it('approves through the ordinary update so the pick is manual, learned and audited', async () => {
    transactionsService.bulkUpdate.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);

    const result = await service.approveTransactions('ws-1', 'u1', ['a', 'b'], 'cat-1');

    expect(result).toEqual({ approved: 2 });
    expect(transactionsService.bulkUpdate).toHaveBeenCalledWith('ws-1', 'u1', [
      { id: 'a', updates: { isVerified: true, categoryId: 'cat-1' } },
      { id: 'b', updates: { isVerified: true, categoryId: 'cat-1' } },
    ]);
  });

  it('settles the receipt of a confirmed scan row and announces it', async () => {
    transactionsService.bulkUpdate.mockResolvedValue([{ id: 'row-1', statementId: 'scan-1' }]);
    receiptRepository.find.mockResolvedValueOnce([{ id: 'receipt-1', statementId: 'scan-1' }]);

    await service.approveTransactions('ws-1', 'u1', ['row-1']);

    expect(receiptRepository.update).toHaveBeenCalledWith(
      { id: 'receipt-1', workspaceId: 'ws-1' },
      expect.objectContaining({ transactionId: 'row-1' }),
    );
    expect(eventEmitter.emit).toHaveBeenCalledWith('receipt.approved', {
      workspaceId: 'ws-1',
      receiptId: 'receipt-1',
      transactionId: 'row-1',
      mode: 'confirmed_scan',
    });
  });

  it("documents the matched bank row and flags the scan's row its duplicate (#687)", async () => {
    transactionsService.bulkUpdate.mockResolvedValue([{ id: 'row-1', statementId: 'scan-1' }]);
    receiptRepository.find.mockResolvedValueOnce([
      { id: 'receipt-1', statementId: 'scan-1', metadata: { transactionMatch: { transactionIds: ['bank-1'] } } },
    ]);
    transactionRepository.findOne.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === 'bank-1' ? { id: 'bank-1' } : { id: 'row-1', taxLocked: false },
    );

    await service.approveTransactions('ws-1', 'u1', ['row-1']);

    expect(transactionRepository.update).toHaveBeenCalledWith(
      { id: 'row-1', workspaceId: 'ws-1' },
      { isDuplicate: true, duplicateOfId: 'bank-1' },
    );
    expect(receiptRepository.update).toHaveBeenCalledWith(
      { id: 'receipt-1', workspaceId: 'ws-1' },
      expect.objectContaining({ transactionId: 'bank-1' }),
    );
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      'receipt.approved',
      expect.objectContaining({ transactionId: 'bank-1', mode: 'attached_to_bank_row' }),
    );
  });

  it('approves as is without touching the category', async () => {
    transactionsService.bulkUpdate.mockResolvedValue([{ id: 'a' }]);

    await service.approveTransactions('ws-1', 'u1', ['a']);

    expect(transactionsService.bulkUpdate).toHaveBeenCalledWith('ws-1', 'u1', [
      { id: 'a', updates: { isVerified: true } },
    ]);
  });

  it('keeps a row by restoring it and confirms one by marking it reviewed', async () => {
    transactionRepository.findOne.mockResolvedValue({ id: 'd', workspaceId: 'ws-1' });
    transactionRepository.findOneBy.mockResolvedValue({ id: 'd', workspaceId: 'ws-1', fingerprint: null });
    transactionRepository.update.mockResolvedValueOnce({ affected: 1 });

    await service.resolveDuplicate('ws-1', 'd', DuplicateDecision.KEEP);

    // Each write only while the row still waits for an answer: two answers at once cannot both win.
    expect(transactionRepository.update).toHaveBeenCalledWith(
      { id: 'd', workspaceId: 'ws-1', isDuplicate: true, isVerified: false },
      expect.objectContaining({ isDuplicate: false }),
    );

    transactionRepository.update.mockResolvedValueOnce({ affected: 1 });
    await service.resolveDuplicate('ws-1', 'd', DuplicateDecision.CONFIRM);
    expect(transactionRepository.update).toHaveBeenLastCalledWith(
      { id: 'd', workspaceId: 'ws-1', isDuplicate: true, isVerified: false },
      { isVerified: true },
    );

    transactionRepository.update.mockResolvedValueOnce({ affected: 0 });
    await expect(service.resolveDuplicate('ws-1', 'd', DuplicateDecision.CONFIRM)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('approves a whole statement without its pending rows: they wait for the bank', async () => {
    const find = vi.fn(async () => []);
    Object.assign(transactionRepository, { find });
    (service as any).statementRepository.findOne = vi.fn(async () => ({ id: 'stmt-1' }));

    await service.approveStatement('ws-1', 'user-1', 'stmt-1');

    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ workspaceId: 'ws-1', statementId: 'stmt-1', isPending: false }),
      }),
    );
  });

  it('does not see suspected duplicates of another workspace', async () => {
    transactionRepository.findOne.mockResolvedValue(null);
    await expect(service.resolveDuplicate('ws-2', 'd', DuplicateDecision.KEEP)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(transactionRepository.findOne).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: 'd', workspaceId: 'ws-2', isDuplicate: true }),
    });
  });
});
