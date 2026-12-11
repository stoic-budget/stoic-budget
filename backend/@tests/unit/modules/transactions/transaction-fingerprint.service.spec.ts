import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Transaction, TransactionType } from '../../../../src/entities/transaction.entity';
import { TransactionFingerprintService } from '../../../../src/modules/transactions/services/transaction-fingerprint.service';

describe('TransactionFingerprintService', () => {
  let service: TransactionFingerprintService;
  let repository: Repository<Transaction>;

  const mockRepository = {
    findOne: vi.fn(),
    find: vi.fn(),
    update: vi.fn(),
    save: vi.fn(),
    createQueryBuilder: vi.fn(),
  };

  const createMockTransaction = (
    id: string,
    date: Date,
    amount: number,
    counterparty: string,
    workspaceId = 'workspace-123',
    currency = 'KZT',
  ): Partial<Transaction> => ({
    id,
    transactionDate: date,
    debit: amount > 0 ? amount : null,
    credit: amount < 0 ? Math.abs(amount) : null,
    amount,
    counterpartyName: counterparty,
    paymentPurpose: 'Payment',
    workspaceId,
    currency,
    transactionType: amount > 0 ? TransactionType.EXPENSE : TransactionType.INCOME,
    fingerprint: null,
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransactionFingerprintService,
        {
          provide: getRepositoryToken(Transaction),
          useValue: mockRepository,
        },
      ],
    }).compile();

    service = module.get<TransactionFingerprintService>(TransactionFingerprintService);
    repository = module.get<Repository<Transaction>>(getRepositoryToken(Transaction));
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('generateFingerprint', () => {
    it('ignores the payment type', () => {
      const base = createMockTransaction('tx-a', new Date('2026-01-15'), 100, 'ACME Store');
      const input = (paymentType: Transaction['paymentType']) => ({
        ...base,
        paymentType,
        workspaceId: 'workspace-123',
        transactionDate: new Date('2026-01-15'),
        amount: 100,
        currency: 'KZT',
        counterpartyName: 'ACME Store',
      });

      expect(service.generateFingerprint(input('card'), 'ACC-1')).toBe(
        service.generateFingerprint(input(null), 'ACC-1'),
      );
    });

    it('should generate a 32-character hex fingerprint', () => {
      const transaction = createMockTransaction(
        'tx1',
        new Date('2024-01-15'),
        10000,
        'Company A',
      ) as any;

      const fingerprint = service.generateFingerprint(transaction, 'KZ123456789012345678');

      expect(fingerprint).toHaveLength(32);
      expect(fingerprint).toMatch(/^[0-9a-f]{32}$/);
    });

    it('should generate same fingerprint for identical transactions', () => {
      const transaction1 = createMockTransaction(
        'tx1',
        new Date('2024-01-15'),
        10000,
        'Company A',
      ) as any;

      const transaction2 = createMockTransaction(
        'tx2',
        new Date('2024-01-15'),
        10000,
        'Company A',
      ) as any;

      const fingerprint1 = service.generateFingerprint(transaction1, 'KZ123456789012345678');
      const fingerprint2 = service.generateFingerprint(transaction2, 'KZ123456789012345678');

      expect(fingerprint1).toBe(fingerprint2);
    });

    it('should generate different fingerprints for different amounts', () => {
      const transaction1 = createMockTransaction(
        'tx1',
        new Date('2024-01-15'),
        10000,
        'Company A',
      ) as any;

      const transaction2 = createMockTransaction(
        'tx2',
        new Date('2024-01-15'),
        20000,
        'Company A',
      ) as any;

      const fingerprint1 = service.generateFingerprint(transaction1, 'KZ123456789012345678');
      const fingerprint2 = service.generateFingerprint(transaction2, 'KZ123456789012345678');

      expect(fingerprint1).not.toBe(fingerprint2);
    });

    it('should generate different fingerprints for different dates', () => {
      const transaction1 = createMockTransaction(
        'tx1',
        new Date('2024-01-15'),
        10000,
        'Company A',
      ) as any;

      const transaction2 = createMockTransaction(
        'tx2',
        new Date('2024-01-16'),
        10000,
        'Company A',
      ) as any;

      const fingerprint1 = service.generateFingerprint(transaction1, 'KZ123456789012345678');
      const fingerprint2 = service.generateFingerprint(transaction2, 'KZ123456789012345678');

      expect(fingerprint1).not.toBe(fingerprint2);
    });

    it('should generate different fingerprints for different merchants', () => {
      const transaction1 = createMockTransaction(
        'tx1',
        new Date('2024-01-15'),
        10000,
        'Company A',
      ) as any;

      const transaction2 = createMockTransaction(
        'tx2',
        new Date('2024-01-15'),
        10000,
        'Company B',
      ) as any;

      const fingerprint1 = service.generateFingerprint(transaction1, 'KZ123456789012345678');
      const fingerprint2 = service.generateFingerprint(transaction2, 'KZ123456789012345678');

      expect(fingerprint1).not.toBe(fingerprint2);
    });

    it('should generate different fingerprints for different workspaces', () => {
      const transaction1 = createMockTransaction(
        'tx1',
        new Date('2024-01-15'),
        10000,
        'Company A',
        'workspace-1',
      ) as any;

      const transaction2 = createMockTransaction(
        'tx2',
        new Date('2024-01-15'),
        10000,
        'Company A',
        'workspace-2',
      ) as any;

      const fingerprint1 = service.generateFingerprint(transaction1, 'KZ123456789012345678');
      const fingerprint2 = service.generateFingerprint(transaction2, 'KZ123456789012345678');

      expect(fingerprint1).not.toBe(fingerprint2);
    });

    it('should generate different fingerprints for different account numbers', () => {
      const transaction = createMockTransaction(
        'tx1',
        new Date('2024-01-15'),
        10000,
        'Company A',
      ) as any;

      const fingerprint1 = service.generateFingerprint(transaction, 'KZ123456789012345678');
      const fingerprint2 = service.generateFingerprint(transaction, 'KZ987654321098765432');

      expect(fingerprint1).not.toBe(fingerprint2);
    });

    it('should handle credit transactions (negative amounts)', () => {
      const transaction = createMockTransaction(
        'tx1',
        new Date('2024-01-15'),
        -10000,
        'Company A',
      ) as any;

      const fingerprint = service.generateFingerprint(transaction, 'KZ123456789012345678');

      expect(fingerprint).toHaveLength(32);
      expect(fingerprint).toMatch(/^[0-9a-f]{32}$/);
    });

    it('should use debit value for direction when debit is set', () => {
      const transaction = {
        workspaceId: 'workspace-123',
        transactionDate: new Date('2024-01-15'),
        amount: 10000,
        debit: 10000,
        credit: null,
        currency: 'KZT',
        counterpartyName: 'Company A',
      } as any;

      const fingerprint = service.generateFingerprint(transaction, 'KZ123456789012345678');

      expect(fingerprint).toHaveLength(32);
    });

    it('should use credit value for direction when credit is set', () => {
      const transaction = {
        workspaceId: 'workspace-123',
        transactionDate: new Date('2024-01-15'),
        amount: 10000,
        debit: null,
        credit: 10000,
        currency: 'KZT',
        counterpartyName: 'Company A',
      } as any;

      const fingerprint = service.generateFingerprint(transaction, 'KZ123456789012345678');

      expect(fingerprint).toHaveLength(32);
    });

    it('should handle transactions without account number', () => {
      const transaction = createMockTransaction(
        'tx1',
        new Date('2024-01-15'),
        10000,
        'Company A',
      ) as any;

      const fingerprint = service.generateFingerprint(transaction);

      expect(fingerprint).toHaveLength(32);
      expect(fingerprint).toMatch(/^[0-9a-f]{32}$/);
    });
  });

  describe('findByFingerprints', () => {
    it('should find multiple transactions by fingerprints', async () => {
      const mockTransactions = [
        createMockTransaction('tx1', new Date('2024-01-15'), 10000, 'Company A'),
        createMockTransaction('tx2', new Date('2024-01-16'), 20000, 'Company B'),
      ];

      const mockQueryBuilder = {
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getMany: vi.fn().mockResolvedValue(mockTransactions),
      };

      mockRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder);

      const result = await service.findByFingerprints('workspace-123', [
        'fingerprint1',
        'fingerprint2',
      ]);

      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'transaction.workspaceId = :workspaceId',
        {
          workspaceId: 'workspace-123',
        },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'transaction.fingerprint IN (:...fingerprints)',
        { fingerprints: ['fingerprint1', 'fingerprint2'] },
      );
      expect(result).toEqual(mockTransactions);
    });

    it('should return empty array for empty fingerprints', async () => {
      const result = await service.findByFingerprints('workspace-123', []);

      expect(result).toEqual([]);
      expect(mockRepository.createQueryBuilder).not.toHaveBeenCalled();
    });
  });
});
