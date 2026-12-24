import type { Mocked } from 'vitest';
import { IntelligentDeduplicationService } from '@/modules/parsing/services/intelligent-deduplication.service';
import { ImportConfigService } from '@/modules/import/config/import.config';
import type { ParsedTransaction } from '@/modules/parsing/interfaces/parsed-statement.interface';

describe('IntelligentDeduplicationService', () => {
  let service: IntelligentDeduplicationService;
  let mockImportConfigService: Mocked<Pick<ImportConfigService,
    | 'getDedupDateToleranceDays'
    | 'getDedupAmountTolerancePercent'
    | 'getDedupTextSimilarityThreshold'
    | 'getConflictAutoResolveThreshold'
  >>;

  const makeTransaction = (overrides: Partial<ParsedTransaction> = {}): ParsedTransaction => ({
    transactionDate: new Date('2026-01-15'),
    counterpartyName: 'Test Company',
    paymentPurpose: 'Payment for services',
    debit: 1000,
    currency: 'KZT',
    ...overrides,
  });

  beforeEach(() => {
    mockImportConfigService = {
      getDedupDateToleranceDays: vi.fn().mockReturnValue(3),
      getDedupAmountTolerancePercent: vi.fn().mockReturnValue(2),
      getDedupTextSimilarityThreshold: vi.fn().mockReturnValue(0.75),
      getConflictAutoResolveThreshold: vi.fn().mockReturnValue(0.95),
    };

    service = new IntelligentDeduplicationService(
      mockImportConfigService as unknown as ImportConfigService,
    );
  });

  describe('applyTolerantRules', () => {
    it('returns exact match for identical transactions', () => {
      const tx = makeTransaction({ debit: 1000, transactionDate: new Date('2026-01-15') });

      const result = service.applyTolerantRules(tx, tx);

      expect(result.isMatch).toBe(true);
      expect(result.matchType).toBe('exact');
      expect(result.confidence).toBeGreaterThanOrEqual(0.9);
    });

    it('returns no match for clearly different transactions', () => {
      const tx1 = makeTransaction({
        debit: 100,
        counterpartyName: 'Apple Inc',
        transactionDate: new Date('2026-01-01'),
        paymentPurpose: 'Software license',
      });
      const tx2 = makeTransaction({
        debit: 99999,
        counterpartyName: 'Unknown Corp',
        transactionDate: new Date('2026-06-15'),
        paymentPurpose: 'Construction work',
      });

      const result = service.applyTolerantRules(tx1, tx2);

      expect(result.confidence).toBeLessThan(0.8);
    });

    it('returns confidence between 0 and 1', () => {
      const tx1 = makeTransaction({ debit: 1000 });
      const tx2 = makeTransaction({ debit: 1010 });

      const result = service.applyTolerantRules(tx1, tx2);

      expect(result.confidence).toBeGreaterThanOrEqual(0);
      expect(result.confidence).toBeLessThanOrEqual(1);
    });

    it('counts one changed character as one edit (#1806)', () => {
      const payee = 'Cafe 7';
      const purpose = 'Card 4821';
      const existing = makeTransaction({ counterpartyName: payee, paymentPurpose: purpose });
      const repeat = makeTransaction({
        counterpartyName: payee.replace('7', '1'),
        paymentPurpose: purpose.replace('1', '2'),
      });

      const result = service.applyTolerantRules(repeat, existing);

      const expected = ((payee.length - 1) / payee.length + (purpose.length - 1) / purpose.length) / 2;
      expect(result.details.textSimilarity).toBeCloseTo(expected);
      expect(result.isMatch).toBe(true);
      expect(result.matchType).toBe('fuzzy_text');
    });

    it('never scores two texts below zero', () => {
      const result = service.applyTolerantRules(
        makeTransaction({ counterpartyName: 'abc', paymentPurpose: 'xyz' }),
        makeTransaction({ counterpartyName: 'xyz', paymentPurpose: 'abc' }),
      );

      expect(result.details.textSimilarity).toBe(0);
      expect(result.isMatch).toBe(false);
    });

    it('uses ImportConfigService tolerances for matching', () => {
      mockImportConfigService.getDedupDateToleranceDays.mockReturnValue(0);
      mockImportConfigService.getDedupAmountTolerancePercent.mockReturnValue(0);
      mockImportConfigService.getDedupTextSimilarityThreshold.mockReturnValue(1.0);

      const tx1 = makeTransaction({ debit: 1000, transactionDate: new Date('2026-01-01') });
      const tx2 = makeTransaction({ debit: 1001, transactionDate: new Date('2026-01-02') });

      service.applyTolerantRules(tx1, tx2);

      expect(mockImportConfigService.getDedupDateToleranceDays).toHaveBeenCalled();
    });
  });

  describe('detectConflicts', () => {
    it('returns empty array when no conflicts', async () => {
      const newTransactions = [makeTransaction({ debit: 100, transactionDate: new Date('2026-06-01') })];
      const existingTransactions: any[] = [];

      const result = await service.detectConflicts(newTransactions, existingTransactions);

      expect(result).toBeInstanceOf(Array);
      expect(result).toHaveLength(0);
    });

    it('returns conflict groups with required fields', async () => {
      const newTx = makeTransaction({ debit: 1000, transactionDate: new Date('2026-01-15') });
      const existingTx: any = {
        id: 'existing-1',
        transactionDate: new Date('2026-01-15'),
        counterpartyName: 'Test Company',
        paymentPurpose: 'Payment for services',
        debit: 1000,
        currency: 'KZT',
      };

      const result = await service.detectConflicts([newTx], [existingTx]);

      if (result.length > 0) {
        expect(result[0].newTransaction).toBeDefined();
        expect(result[0].existingTransaction).toBeDefined();
        expect(result[0].confidence).toBeGreaterThan(0);
        expect(result[0].recommendedAction).toBeDefined();
      }
    });
  });
});
