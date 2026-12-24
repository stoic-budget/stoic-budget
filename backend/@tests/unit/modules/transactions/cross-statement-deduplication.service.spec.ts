import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Transaction } from '../../../../src/entities/transaction.entity';
import { occurrenceFingerprint } from '../../../../src/common/utils/fingerprint.util';
import { CrossStatementDeduplicationService } from '../../../../src/modules/transactions/services/cross-statement-deduplication.service';

describe('CrossStatementDeduplicationService', () => {
  let service: CrossStatementDeduplicationService;
  let repository: Repository<Transaction>;

  const mockRepository = {
    find: vi.fn(),
    findBy: vi.fn(),
    findOneBy: vi.fn(),
    update: vi.fn(),
    // Whether the row's statement is in the trash (unmarkDuplicate refuses then): it is not.
    exists: vi.fn(async () => false),
    // unmarkDuplicate runs in a transaction on the same repository.
    manager: { transaction: vi.fn(async (work: any) => work({ getRepository: () => mockRepository })) },
    // The tax-lock check of a merge: no row, nor loan interest split off one, is filed.
    count: vi.fn(async () => 0),
    createQueryBuilder: vi.fn(() => ({
      setFindOptions: vi.fn().mockReturnThis(),
      innerJoin: vi.fn().mockReturnThis(),
      getCount: vi.fn(async () => 0),
    })),
  };

  const createMockTransaction = (
    id: string,
    date: Date,
    amount: number,
    counterparty: string,
    purpose: string,
    statementId: string,
  ): Partial<Transaction> => ({
    id,
    transactionDate: date,
    debit: amount > 0 ? amount : null,
    credit: amount < 0 ? Math.abs(amount) : null,
    amount,
    counterpartyName: counterparty,
    paymentPurpose: purpose,
    statementId,
    workspaceId: 'workspace-123',
    isDuplicate: false,
    currency: 'KZT',
    transactionType: amount > 0 ? ('expense' as any) : ('income' as any),
    isVerified: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CrossStatementDeduplicationService,
        {
          provide: getRepositoryToken(Transaction),
          useValue: mockRepository,
        },
      ],
    }).compile();

    service = module.get<CrossStatementDeduplicationService>(CrossStatementDeduplicationService);
    repository = module.get<Repository<Transaction>>(getRepositoryToken(Transaction));
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('findDuplicates', () => {
    // An XLSX row stored before #1775 read "Unknown" with the description as its purpose;
    // the same row read now names the payee and leaves the purpose empty.
    it('flags a re-read row against the same row stored with an "Unknown" payee (#1775)', async () => {
      const date = new Date('2026-03-02');
      const description = 'ACME Store purchase';
      const transactions = [
        createMockTransaction('new', date, 40, description, '', 'stmt2'),
        createMockTransaction('old', date, 40, 'Unknown', description, 'stmt1'),
      ];
      mockRepository.find.mockResolvedValueOnce(transactions.slice(0, 1));
      mockRepository.find.mockResolvedValueOnce(transactions);

      const groups = await service.findDuplicates('workspace-123');

      expect(groups.map(group => [group.master.id, group.duplicates[0].transaction.id])).toEqual([
        ['new', 'old'],
      ]);
      expect(groups[0].duplicates[0].similarity).toBe(1);
    });

    it('leaves two "Unknown" rows of different payees apart (#1775)', async () => {
      const date = new Date('2026-03-02');
      const transactions = [
        createMockTransaction('cafe', date, 40, 'Unknown', 'Example Cafe', 'stmt2'),
        createMockTransaction('store', date, 40, 'Unknown', 'ACME Store purchase', 'stmt1'),
      ];
      mockRepository.find.mockResolvedValueOnce(transactions.slice(0, 1));
      mockRepository.find.mockResolvedValueOnce(transactions);

      expect(await service.findDuplicates('workspace-123')).toEqual([]);
    });

    it('should find exact duplicates with same date, amount, and counterparty', async () => {
      const date = new Date('2024-01-15');
      const transactions = [
        createMockTransaction('tx1', date, 10000, 'Company A', 'Payment for services', 'stmt1'),
        createMockTransaction('tx2', date, 10000, 'Company A', 'Payment for services', 'stmt2'),
      ];

      mockRepository.find.mockResolvedValueOnce(transactions.slice(0, 1)); // To check
      mockRepository.find.mockResolvedValueOnce(transactions); // Potential duplicates

      const groups = await service.findDuplicates('workspace-123');

      expect(groups.length).toBe(1);
      expect(groups[0].master.id).toBe('tx1');
      expect(groups[0].duplicates.length).toBe(1);
      expect(groups[0].duplicates[0].transaction.id).toBe('tx2');
      expect(groups[0].duplicates[0].similarity).toBeGreaterThan(0.9);
      expect(groups[0].duplicates[0].matchType).toBe('exact');
    });

    it('does not flag a refund as a duplicate of the original charge with the same amount/counterparty/date', async () => {
      const date = new Date('2024-01-15');
      const transactions = [
        createMockTransaction('charge', date, 15000, 'Magnum Cash&Carry', 'Purchase, receipt #4521', 'stmt1'),
        createMockTransaction('refund', date, -15000, 'Magnum Cash&Carry', 'Refund, receipt #4521', 'stmt1'),
      ];

      mockRepository.find.mockResolvedValueOnce(transactions.slice(0, 1));
      mockRepository.find.mockResolvedValueOnce(transactions);

      const groups = await service.findDuplicates('workspace-123');

      expect(groups).toEqual([]);
    });

    it('does not treat same-amount transactions in different currencies as duplicates', async () => {
      const date = new Date('2024-01-15');
      const transactions = [
        { ...createMockTransaction('tx1', date, 10000, 'Company A', 'Payment', 'stmt1'), currency: 'KZT' },
        { ...createMockTransaction('tx2', date, 10000, 'Company A', 'Payment', 'stmt2'), currency: 'USD' },
      ];

      mockRepository.find.mockResolvedValueOnce(transactions.slice(0, 1));
      mockRepository.find.mockResolvedValueOnce(transactions);

      const groups = await service.findDuplicates('workspace-123');

      expect(groups).toEqual([]);
    });

    it('should not treat two parts of the same split as duplicates of each other', async () => {
      const date = new Date('2024-01-15');
      // An even split produces rows identical in date, amount, counterparty and
      // purpose — otherwise an exact (1.0) match.
      const transactions = [
        {
          ...createMockTransaction('tx1', date, 6000, 'Magnum', 'Groceries', 'stmt1'),
          splitGroupId: 'grp-1',
          splitIndex: 0,
        },
        {
          ...createMockTransaction('tx2', date, 6000, 'Magnum', 'Groceries', 'stmt1'),
          splitGroupId: 'grp-1',
          splitIndex: 1,
        },
      ];

      mockRepository.find.mockResolvedValueOnce(transactions.slice(0, 1));
      mockRepository.find.mockResolvedValueOnce(transactions);

      const groups = await service.findDuplicates('workspace-123');

      expect(groups).toEqual([]);
    });

    it('should still flag a split part against an unrelated identical transaction', async () => {
      const date = new Date('2024-01-15');
      const transactions = [
        {
          ...createMockTransaction('tx1', date, 6000, 'Magnum', 'Groceries', 'stmt1'),
          splitGroupId: 'grp-1',
          splitIndex: 0,
        },
        createMockTransaction('tx2', date, 6000, 'Magnum', 'Groceries', 'stmt2'),
      ];

      mockRepository.find.mockResolvedValueOnce(transactions.slice(0, 1));
      mockRepository.find.mockResolvedValueOnce(transactions);

      const groups = await service.findDuplicates('workspace-123');

      expect(groups.length).toBe(1);
      expect(groups[0].duplicates[0].transaction.id).toBe('tx2');
    });

    it('never pairs a pending row with its booked look-alike, either way round', async () => {
      const date = new Date('2024-01-15');
      const pending = {
        ...createMockTransaction('pending', date, 1500, 'ACME Store', 'Wireless Buds', 'stmt1'),
        isPending: true,
      };
      const booked = createMockTransaction('booked', date, 1500, 'ACME Store', 'Wireless Buds', 'stmt2');

      mockRepository.find.mockResolvedValueOnce([pending, booked]);
      mockRepository.find.mockResolvedValueOnce([pending, booked]);

      expect(await service.findDuplicates('workspace-123')).toEqual([]);
    });

    describe('bank reference', () => {
      const date = new Date('2024-01-15');
      const payee = 'ACME Store - Wireless Buds';
      const syncAccount = '0b8f4c1e-5a7d-4e2b-9c3f-1a2b3c4d5e6f';
      const withReference = (row: Partial<Transaction>, documentNumber: string) => ({
        ...row,
        documentNumber,
      });

      it('one reference makes a duplicate even when the bank words the row differently', async () => {
        const rows = [
          withReference(createMockTransaction('tx1', date, 4500, payee, 'Card purchase', 'stmt1'), `${syncAccount}:TX-0001`),
          withReference(createMockTransaction('tx2', new Date('2024-01-17'), 4500, 'ACME', 'POS 4471', 'stmt2'), `${syncAccount}:TX-0001`),
        ];
        mockRepository.find.mockResolvedValueOnce(rows.slice(0, 1));
        mockRepository.find.mockResolvedValueOnce(rows);

        const groups = await service.findDuplicates('workspace-123');

        expect(groups).toHaveLength(1);
        expect(groups[0].duplicates[0]).toMatchObject({ similarity: 1, matchType: 'exact' });
        expect(groups[0].duplicates[0].matchedFields).toContain('documentNumber');
      });

      it('two provider ids of one account are two payments, however alike', async () => {
        const rows = [
          withReference(createMockTransaction('tx1', date, 4500, payee, 'Card purchase', 'stmt1'), `${syncAccount}:TX-0001`),
          withReference(createMockTransaction('tx2', date, 4500, payee, 'Card purchase', 'stmt2'), `${syncAccount}:TX-0002`),
        ];
        mockRepository.find.mockResolvedValueOnce(rows.slice(0, 1));
        mockRepository.find.mockResolvedValueOnce(rows);

        expect(await service.findDuplicates('workspace-123')).toEqual([]);
      });

      it('a synced row and an uploaded file of the same payment still match on the rest', async () => {
        const rows = [
          withReference(createMockTransaction('tx1', date, 4500, payee, 'Card purchase', 'stmt1'), `${syncAccount}:TX-0001`),
          withReference(createMockTransaction('tx2', date, 4500, payee, 'Card purchase', 'stmt2'), 'TX-0001-FILE'),
        ];
        mockRepository.find.mockResolvedValueOnce(rows.slice(0, 1));
        mockRepository.find.mockResolvedValueOnce(rows);

        const groups = await service.findDuplicates('workspace-123');

        expect(groups).toHaveLength(1);
        expect(groups[0].duplicates[0].matchedFields).not.toContain('documentNumber');
      });
    });

    describe('with the statements the rows came from', () => {
      type StatementRow = { id: string; accountNumber: string; fileType: string; deletedAt: Date | null };
      const withStatements = (statements: StatementRow[]) => {
        (mockRepository.manager as any).getRepository = () => ({ find: async () => statements });
      };
      const statement = (id: string, fileType = 'pdf', deletedAt: Date | null = null): StatementRow => ({
        id,
        accountNumber: 'CZ01',
        fileType,
        deletedAt,
      });
      afterEach(() => {
        delete (mockRepository.manager as any).getRepository;
      });

      it("a PDF's repeated variable symbol does not make next month's rent a duplicate", async () => {
        withStatements([statement('jan'), statement('feb')]);
        const landlord = 'ACME Property s.r.o.';
        const rows = [
          { ...createMockTransaction('jan-rent', new Date('2026-01-28'), 15000, landlord, 'Rent', 'jan'), documentNumber: '2026001' },
          { ...createMockTransaction('feb-rent', new Date('2026-02-27'), 15000, landlord, 'Rent', 'feb'), documentNumber: '2026001' },
        ];
        mockRepository.find.mockResolvedValueOnce(rows.slice(1));
        mockRepository.find.mockResolvedValueOnce(rows);

        expect(await service.findDuplicates('workspace-123', 'feb')).toEqual([]);
      });

      it('never takes a row of a statement in the trash for an original', async () => {
        withStatements([statement('trashed', 'pdf', new Date('2026-03-20')), statement('right')]);
        const rows = [
          createMockTransaction('old', new Date('2026-03-10'), 4500, 'ACME Store - Wireless Buds', 'Card', 'trashed'),
          createMockTransaction('new', new Date('2026-03-10'), 4500, 'ACME Store - Wireless Buds', 'Card', 'right'),
        ];
        mockRepository.find.mockResolvedValueOnce(rows.slice(1));
        mockRepository.find.mockResolvedValueOnce(rows);

        expect(await service.findDuplicates('workspace-123', 'right')).toEqual([]);
      });

      it("a file that names no account is compared with the account's own export", async () => {
        withStatements([statement('ofx', 'ofx'), { ...statement('qif', 'qif'), accountNumber: 'Unknown' }]);
        const rows = [
          createMockTransaction('old', new Date('2026-03-12'), 1820, 'Contoso Bakery - Rye Loaf', 'Card', 'ofx'),
          createMockTransaction('new', new Date('2026-03-12'), 1820, 'CONTOSO BAKERY RYE LOAF', 'Card', 'qif'),
        ];
        mockRepository.find.mockResolvedValueOnce(rows.slice(1));
        mockRepository.find.mockResolvedValueOnce(rows);

        const groups = await service.findDuplicates('workspace-123', 'qif', 0.85, undefined, true);

        expect(groups.map(group => [group.master.id, group.duplicates.map(d => d.transaction.id)])).toEqual([
          ['new', ['old']],
        ]);
      });

      it('pairs two identical payments of a new export each with its own original', async () => {
        withStatements([statement('old', 'csv'), statement('new', 'csv')]);
        const coffee = (id: string, statementId: string, payee: string) =>
          createMockTransaction(id, new Date('2026-03-10'), 350, payee, 'Coffee', statementId);
        const rows = [
          coffee('old-1', 'old', 'ACME Coffee Store 12'),
          coffee('old-2', 'old', 'ACME Coffee Store 12'),
          coffee('new-1', 'new', 'ACME COFFEE STORE'),
          coffee('new-2', 'new', 'ACME COFFEE STORE'),
        ];
        mockRepository.find.mockResolvedValueOnce(rows.slice(2));
        mockRepository.find.mockResolvedValueOnce(rows);

        const groups = await service.findDuplicates('workspace-123', 'new', 0.85, undefined, true);

        expect(groups.map(group => [group.master.id, group.duplicates.map(d => d.transaction.id)])).toEqual([
          ['new-1', ['old-1']],
          ['new-2', ['old-2']],
        ]);
      });
    });

    it('should find fuzzy duplicates with similar counterparty names', async () => {
      const date = new Date('2024-01-15');
      const transactions = [
        createMockTransaction('tx1', date, 10000, 'Company A Ltd', 'Payment', 'stmt1'),
        createMockTransaction('tx2', date, 10000, 'Company A Limited', 'Payment', 'stmt2'),
      ];

      mockRepository.find.mockResolvedValueOnce(transactions.slice(0, 1));
      mockRepository.find.mockResolvedValueOnce(transactions);

      const groups = await service.findDuplicates('workspace-123');

      expect(groups.length).toBe(1);
      expect(groups[0].duplicates[0].similarity).toBeGreaterThan(0.85);
    });

    it('should handle date tolerance (±7 days)', async () => {
      const baseDate = new Date('2024-01-15');
      const nearDate = new Date('2024-01-17'); // 2 days later
      const farDate = new Date('2024-01-25'); // 10 days later

      const transactions = [
        createMockTransaction('tx1', baseDate, 10000, 'Company A', 'Payment', 'stmt1'),
        createMockTransaction('tx2', nearDate, 10000, 'Company A', 'Payment', 'stmt2'),
        createMockTransaction('tx3', farDate, 10000, 'Company A', 'Payment', 'stmt3'),
      ];

      mockRepository.find.mockResolvedValueOnce(transactions.slice(0, 1));
      mockRepository.find.mockResolvedValueOnce(transactions);

      const groups = await service.findDuplicates('workspace-123');

      expect(groups.length).toBe(1);
      expect(groups[0].duplicates.some(d => d.transaction.id === 'tx2')).toBe(true);
      // tx3 should not be included (too far apart)
    });

    it('should respect threshold parameter', async () => {
      const date = new Date('2024-01-15');
      const transactions = [
        createMockTransaction('tx1', date, 10000, 'Company A', 'Payment for services', 'stmt1'),
        createMockTransaction('tx2', date, 10000, 'Company B', 'Different purpose', 'stmt2'),
      ];

      mockRepository.find.mockResolvedValueOnce(transactions.slice(0, 1));
      mockRepository.find.mockResolvedValueOnce(transactions);

      // With high threshold, should not match
      const groupsHighThreshold = await service.findDuplicates('workspace-123', undefined, 0.95);
      expect(groupsHighThreshold.length).toBe(0);

      // With low threshold, might match
      const groupsLowThreshold = await service.findDuplicates('workspace-123', undefined, 0.5);
      // Result depends on similarity calculation
    });

    it('should filter by statement ID when provided', async () => {
      const date = new Date('2024-01-15');
      const transactions = [
        createMockTransaction('tx1', date, 10000, 'Company A', 'Payment', 'stmt1'),
      ];

      mockRepository.find
        .mockResolvedValueOnce(transactions) // Specific statement
        .mockResolvedValueOnce(transactions); // All potential duplicates

      await service.findDuplicates('workspace-123', 'stmt1');

      // Verify first call filters by statement
      expect(mockRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            statementId: 'stmt1',
          }),
        }),
      );
    });

    it('should not match transactions already marked as duplicates', async () => {
      const date = new Date('2024-01-15');
      const transactions = [
        createMockTransaction('tx1', date, 10000, 'Company A', 'Payment', 'stmt1'),
        {
          ...createMockTransaction('tx2', date, 10000, 'Company A', 'Payment', 'stmt2'),
          isDuplicate: true,
        },
      ];

      mockRepository.find.mockResolvedValueOnce(transactions.slice(0, 1));
      mockRepository.find.mockResolvedValueOnce(transactions);

      const groups = await service.findDuplicates('workspace-123');

      // tx2 should be excluded because isDuplicate = true
      expect(groups.length).toBe(0);
    });

    it('should return empty array when no duplicates found', async () => {
      mockRepository.find.mockResolvedValueOnce([]);

      const groups = await service.findDuplicates('workspace-123');

      expect(groups).toEqual([]);
    });
  });

  describe('markDuplicates', () => {
    it('should mark transactions as duplicates with correct metadata', async () => {
      const date = new Date('2024-01-15');
      const master = createMockTransaction('master', date, 10000, 'Company A', 'Payment', 'stmt1');
      const duplicate1 = createMockTransaction(
        'dup1',
        date,
        10000,
        'Company A',
        'Payment',
        'stmt2',
      );
      const duplicate2 = createMockTransaction(
        'dup2',
        date,
        10000,
        'Company A',
        'Payment',
        'stmt3',
      );

      const groups = [
        {
          master: master as Transaction,
          duplicates: [
            {
              transaction: duplicate1 as Transaction,
              similarity: 0.95,
              matchType: 'exact' as const,
              matchedFields: [],
            },
            {
              transaction: duplicate2 as Transaction,
              similarity: 0.92,
              matchType: 'fuzzy' as const,
              matchedFields: [],
            },
          ],
          confidence: 0.935,
        },
      ];

      mockRepository.update.mockResolvedValue({ affected: 1 });

      const markedCount = await service.markDuplicates(groups);

      expect(markedCount).toBe(2);
      expect(mockRepository.update).toHaveBeenCalledTimes(2);
      expect(mockRepository.update).toHaveBeenCalledWith('dup1', {
        isDuplicate: true,
        duplicateOfId: 'master',
        duplicateConfidence: 0.95,
        duplicateMatchType: 'exact',
      });
      expect(mockRepository.update).toHaveBeenCalledWith('dup2', {
        isDuplicate: true,
        duplicateOfId: 'master',
        duplicateConfidence: 0.92,
        duplicateMatchType: 'fuzzy',
      });
    });
  });

  describe('mergeDuplicates', () => {
    it('should merge duplicates into master transaction', async () => {
      const transactions = [
        createMockTransaction('master', new Date(), 10000, 'Company A', 'Payment', 'stmt1'),
        createMockTransaction('dup1', new Date(), 10000, 'Company A', 'Payment', 'stmt2'),
      ];

      mockRepository.findBy.mockResolvedValue(transactions);
      mockRepository.update.mockResolvedValue({ affected: 1 });

      const result = await service.mergeDuplicates(['master', 'dup1'], 'workspace1');

      expect(result.id).toBe('master');
      expect(mockRepository.findBy).toHaveBeenCalledWith({
        id: expect.anything(),
        workspaceId: 'workspace1',
      });
      expect(mockRepository.update).toHaveBeenCalledWith('dup1', {
        isDuplicate: true,
        duplicateOfId: 'master',
        duplicateConfidence: 1.0,
        duplicateMatchType: 'manual',
      });
    });

    it('should throw error if less than 2 transactions provided', async () => {
      await expect(service.mergeDuplicates(['tx1'], 'workspace1')).rejects.toThrow(
        'At least 2 transactions required for merge',
      );
    });

    it('should throw error if transactions not found', async () => {
      mockRepository.findBy.mockResolvedValue([]);

      await expect(service.mergeDuplicates(['tx1', 'tx2'], 'workspace1')).rejects.toThrow(
        'One or more transactions not found',
      );
    });

    it("does not merge another workspace's transaction even if its id is guessed", async () => {
      // Only the caller's own transaction ('master') belongs to 'workspace1';
      // 'foreign' belongs to another workspace and must not be returned by a
      // workspace-scoped findBy, so the length check below should fail closed.
      mockRepository.findBy.mockResolvedValue([
        createMockTransaction('master', new Date(), 10000, 'Company A', 'Payment', 'stmt1'),
      ]);

      await expect(service.mergeDuplicates(['master', 'foreign'], 'workspace1')).rejects.toThrow(
        'One or more transactions not found',
      );
    });
  });

  describe('unmarkDuplicate', () => {
    it('should unmark transaction as duplicate', async () => {
      const transaction = {
        ...createMockTransaction('tx1', new Date(), 10000, 'Company A', 'Payment', 'stmt1'),
        isDuplicate: false,
        duplicateOfId: null,
        fingerprint: null,
      };

      mockRepository.update.mockResolvedValue({ affected: 1 });
      mockRepository.findOneBy.mockResolvedValue(transaction);

      const result = await service.unmarkDuplicate('tx1', 'workspace1');

      expect(mockRepository.findOneBy).toHaveBeenCalledWith({
        id: 'tx1',
        workspaceId: 'workspace1',
      });
      expect(mockRepository.update).toHaveBeenCalledWith(
        { id: 'tx1', workspaceId: 'workspace1' },
        {
          isDuplicate: false,
          duplicateOfId: null,
          duplicateConfidence: null,
          duplicateMatchType: null,
          fingerprint: null,
        },
      );
      expect(result.isDuplicate).toBe(false);
    });

    it('keeps its fingerprint when no counted row holds it', async () => {
      mockRepository.update.mockResolvedValue({ affected: 1 });
      mockRepository.findOneBy.mockResolvedValue({ id: 'tx1', isDuplicate: true, fingerprint: 'fp-1' });
      mockRepository.find.mockResolvedValueOnce([]);

      await service.unmarkDuplicate('tx1', 'workspace1');

      expect(mockRepository.update).toHaveBeenCalledWith(
        { id: 'tx1', workspaceId: 'workspace1' },
        expect.objectContaining({ isDuplicate: false, fingerprint: 'fp-1' }),
      );
    });

    it('takes the next occurrence fingerprint when a counted row holds its own', async () => {
      mockRepository.update.mockResolvedValue({ affected: 1 });
      mockRepository.findOneBy.mockResolvedValue({ id: 'tx1', isDuplicate: true, fingerprint: 'fp-1' });
      mockRepository.find.mockResolvedValueOnce([
        { id: 'tx0', fingerprint: 'fp-1', isDuplicate: false },
      ]);

      await service.unmarkDuplicate('tx1', 'workspace1');

      expect(mockRepository.update).toHaveBeenCalledWith(
        { id: 'tx1', workspaceId: 'workspace1' },
        expect.objectContaining({ fingerprint: occurrenceFingerprint('fp-1', 2) }),
      );
    });

    it('should throw error if transaction not found', async () => {
      mockRepository.update.mockResolvedValue({ affected: 1 });
      mockRepository.findOneBy.mockResolvedValue(null);

      await expect(service.unmarkDuplicate('nonexistent', 'workspace1')).rejects.toThrow(
        'Transaction not found',
      );
    });

    it("does not unmark another workspace's transaction even if its id is guessed", async () => {
      mockRepository.findOneBy.mockResolvedValue(null);

      await expect(service.unmarkDuplicate('foreign-tx', 'workspace1')).rejects.toThrow(
        'Transaction not found',
      );
      expect(mockRepository.update).not.toHaveBeenCalled();
    });
  });
});
