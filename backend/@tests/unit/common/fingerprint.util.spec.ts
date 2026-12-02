import {
  generateTransactionFingerprint,
  normalizeForFingerprint,
  type OccurrenceHolder,
  occurrenceFingerprint,
  occurrencesOf,
  placeAmongRepeats,
} from '../../../src/common/utils/fingerprint.util';
import { createHash } from 'crypto';

describe('Fingerprint Utility', () => {
  describe('generateTransactionFingerprint', () => {
    it('should generate consistent fingerprints for identical inputs', () => {
      const input = {
        workspaceId: 'workspace-123',
        accountNumber: 'KZ123456789012345678',
        date: new Date('2024-01-15'),
        amount: 1500.5,
        currency: 'KZT',
        direction: 'debit' as const,
        merchant: 'Test Merchant',
      };

      const fingerprint1 = generateTransactionFingerprint(input);
      const fingerprint2 = generateTransactionFingerprint(input);

      expect(fingerprint1).toBe(fingerprint2);
      expect(fingerprint1).toHaveLength(32);
      expect(fingerprint1).toMatch(/^[a-f0-9]{32}$/);
    });

    it('should generate different fingerprints for different workspace IDs', () => {
      const input1 = {
        workspaceId: 'workspace-123',
        accountNumber: 'KZ123456789012345678',
        date: new Date('2024-01-15'),
        amount: 1500.5,
        currency: 'KZT',
        direction: 'debit' as const,
        merchant: 'Test Merchant',
      };

      const input2 = { ...input1, workspaceId: 'workspace-456' };

      const fingerprint1 = generateTransactionFingerprint(input1);
      const fingerprint2 = generateTransactionFingerprint(input2);

      expect(fingerprint1).not.toBe(fingerprint2);
    });

    it('should generate different fingerprints for different amounts', () => {
      const input1 = {
        workspaceId: 'workspace-123',
        accountNumber: 'KZ123456789012345678',
        date: new Date('2024-01-15'),
        amount: 1500.5,
        currency: 'KZT',
        direction: 'debit' as const,
        merchant: 'Test Merchant',
      };

      const input2 = { ...input1, amount: 1500.51 };

      const fingerprint1 = generateTransactionFingerprint(input1);
      const fingerprint2 = generateTransactionFingerprint(input2);

      expect(fingerprint1).not.toBe(fingerprint2);
    });

    it('should generate different fingerprints for different dates', () => {
      const input1 = {
        workspaceId: 'workspace-123',
        accountNumber: 'KZ123456789012345678',
        date: new Date('2024-01-15'),
        amount: 1500.5,
        currency: 'KZT',
        direction: 'debit' as const,
        merchant: 'Test Merchant',
      };

      const input2 = { ...input1, date: new Date('2024-01-16') };

      const fingerprint1 = generateTransactionFingerprint(input1);
      const fingerprint2 = generateTransactionFingerprint(input2);

      expect(fingerprint1).not.toBe(fingerprint2);
    });

    it('should generate different fingerprints for different directions', () => {
      const input1 = {
        workspaceId: 'workspace-123',
        accountNumber: 'KZ123456789012345678',
        date: new Date('2024-01-15'),
        amount: 1500.5,
        currency: 'KZT',
        direction: 'debit' as const,
        merchant: 'Test Merchant',
      };

      const input2 = { ...input1, direction: 'credit' as const };

      const fingerprint1 = generateTransactionFingerprint(input1);
      const fingerprint2 = generateTransactionFingerprint(input2);

      expect(fingerprint1).not.toBe(fingerprint2);
    });

    it('should normalize date strings to YYYY-MM-DD format', () => {
      const input1 = {
        workspaceId: 'workspace-123',
        accountNumber: 'KZ123456789012345678',
        date: new Date('2024-01-15T10:30:00.000Z'),
        amount: 1500.5,
        currency: 'KZT',
        direction: 'debit' as const,
        merchant: 'Test Merchant',
      };

      const input2 = {
        ...input1,
        date: '2024-01-15',
      };

      const fingerprint1 = generateTransactionFingerprint(input1);
      const fingerprint2 = generateTransactionFingerprint(input2);

      expect(fingerprint1).toBe(fingerprint2);
    });

    it('should normalize amounts to 2 decimal places', () => {
      const input1 = {
        workspaceId: 'workspace-123',
        accountNumber: 'KZ123456789012345678',
        date: new Date('2024-01-15'),
        amount: 1500.5,
        currency: 'KZT',
        direction: 'debit' as const,
        merchant: 'Test Merchant',
      };

      const input2 = { ...input1, amount: 1500.5 };

      const fingerprint1 = generateTransactionFingerprint(input1);
      const fingerprint2 = generateTransactionFingerprint(input2);

      expect(fingerprint1).toBe(fingerprint2);
    });

    it('should normalize merchant names to lowercase', () => {
      const input1 = {
        workspaceId: 'workspace-123',
        accountNumber: 'KZ123456789012345678',
        date: new Date('2024-01-15'),
        amount: 1500.5,
        currency: 'KZT',
        direction: 'debit' as const,
        merchant: 'Test Merchant',
      };

      const input2 = { ...input1, merchant: 'TEST MERCHANT' };

      const fingerprint1 = generateTransactionFingerprint(input1);
      const fingerprint2 = generateTransactionFingerprint(input2);

      expect(fingerprint1).toBe(fingerprint2);
    });

    it('should normalize currency to uppercase', () => {
      const input1 = {
        workspaceId: 'workspace-123',
        accountNumber: 'KZ123456789012345678',
        date: new Date('2024-01-15'),
        amount: 1500.5,
        currency: 'kzt',
        direction: 'debit' as const,
        merchant: 'Test Merchant',
      };

      const input2 = { ...input1, currency: 'KZT' };

      const fingerprint1 = generateTransactionFingerprint(input1);
      const fingerprint2 = generateTransactionFingerprint(input2);

      expect(fingerprint1).toBe(fingerprint2);
    });

    it('should truncate merchant names to 50 characters', () => {
      const longMerchant = 'A'.repeat(100);
      const input1 = {
        workspaceId: 'workspace-123',
        accountNumber: 'KZ123456789012345678',
        date: new Date('2024-01-15'),
        amount: 1500.5,
        currency: 'KZT',
        direction: 'debit' as const,
        merchant: longMerchant,
      };

      const input2 = { ...input1, merchant: longMerchant.substring(0, 50) };

      const fingerprint1 = generateTransactionFingerprint(input1);
      const fingerprint2 = generateTransactionFingerprint(input2);

      expect(fingerprint1).toBe(fingerprint2);
    });

    it('should trim whitespace from merchant names', () => {
      const input1 = {
        workspaceId: 'workspace-123',
        accountNumber: 'KZ123456789012345678',
        date: new Date('2024-01-15'),
        amount: 1500.5,
        currency: 'KZT',
        direction: 'debit' as const,
        merchant: '  Test Merchant  ',
      };

      const input2 = { ...input1, merchant: 'Test Merchant' };

      const fingerprint1 = generateTransactionFingerprint(input1);
      const fingerprint2 = generateTransactionFingerprint(input2);

      expect(fingerprint1).toBe(fingerprint2);
    });

    it('should handle different account numbers', () => {
      const input1 = {
        workspaceId: 'workspace-123',
        accountNumber: 'KZ123456789012345678',
        date: new Date('2024-01-15'),
        amount: 1500.5,
        currency: 'KZT',
        direction: 'debit' as const,
        merchant: 'Test Merchant',
      };

      const input2 = { ...input1, accountNumber: 'KZ987654321098765432' };

      const fingerprint1 = generateTransactionFingerprint(input1);
      const fingerprint2 = generateTransactionFingerprint(input2);

      expect(fingerprint1).not.toBe(fingerprint2);
    });
  });

  describe('normalizeForFingerprint', () => {
    it('should convert to lowercase', () => {
      expect(normalizeForFingerprint('TEST STRING')).toBe('test string');
    });

    it('should trim whitespace', () => {
      expect(normalizeForFingerprint('  test string  ')).toBe('test string');
    });

    it('should collapse multiple spaces to single space', () => {
      expect(normalizeForFingerprint('test    string   with   spaces')).toBe(
        'test string with spaces',
      );
    });

    it('should handle empty strings', () => {
      expect(normalizeForFingerprint('')).toBe('');
    });

    it('should handle strings with only whitespace', () => {
      expect(normalizeForFingerprint('   ')).toBe('');
    });
  });
});

describe('placeAmongRepeats', () => {
  const base = 'a'.repeat(32);
  const at = (occurrence: number, id: string, documentNumber: string | null): OccurrenceHolder => ({
    id,
    fingerprint: occurrenceFingerprint(base, occurrence),
    documentNumber,
  });
  /** Judged as the pull of provider row ACT-1:F-2 would judge it. */
  const judge = {
    isSame: (holder: OccurrenceHolder) => holder.documentNumber === 'ACT-1:F-2',
    isOther: (holder: OccurrenceHolder) =>
      !!holder.documentNumber?.startsWith('ACT-1:') && holder.documentNumber !== 'ACT-1:F-2',
  };

  it('lists fifty occurrences, the plain fingerprint first', () => {
    expect(occurrencesOf(base)).toHaveLength(50);
    expect(occurrencesOf(base)[0]).toBe(base);
  });

  it('takes the first occurrence when nothing holds it', () => {
    expect(placeAmongRepeats(base, [], judge)).toEqual({ fingerprint: base, duplicateOfId: null });
  });

  it('passes over another payment and takes the next occurrence', () => {
    expect(placeAmongRepeats(base, [at(1, 'fare-1', 'ACT-1:F-1')], judge)).toEqual({
      fingerprint: occurrenceFingerprint(base, 2),
      duplicateOfId: null,
    });
  });

  it('passes over occurrences other new rows already took', () => {
    const taken = new Set([occurrenceFingerprint(base, 2)]);
    expect(placeAmongRepeats(base, [at(1, 'fare-1', 'ACT-1:F-1')], judge, taken).fingerprint).toBe(
      occurrenceFingerprint(base, 3),
    );
  });

  it('is a duplicate of a holder that is not another payment, such as an uploaded row', () => {
    expect(placeAmongRepeats(base, [at(1, 'printed-1', '000123')], judge)).toEqual({
      fingerprint: base,
      duplicateOfId: 'printed-1',
    });
  });

  it('is a duplicate of a holder with its own id, even past a free occurrence', () => {
    const holders = [at(1, 'fare-1', 'ACT-1:F-1'), at(3, 'fare-2', 'ACT-1:F-2')];
    expect(placeAmongRepeats(base, holders, judge)).toEqual({
      fingerprint: occurrenceFingerprint(base, 3),
      duplicateOfId: 'fare-2',
    });
  });

  it('keeps no fingerprint once every occurrence is another payment', () => {
    const holders = occurrencesOf(base).map((fingerprint, index) => ({
      id: `fare-${index}`,
      fingerprint,
      documentNumber: `ACT-1:X-${index}`,
    }));
    expect(placeAmongRepeats(base, holders, judge)).toEqual({ fingerprint: null, duplicateOfId: null });
  });
});

describe("generateTransactionFingerprint in the currency's minor units (#1139)", () => {
  const row = {
    workspaceId: 'workspace-1',
    accountNumber: 'ACC-1',
    date: '2026-03-02',
    direction: 'debit' as const,
    merchant: 'ACME Store',
  };

  it('keeps two KWD rows one fils apart apart', () => {
    const a = generateTransactionFingerprint({ ...row, amount: 12.345, currency: 'KWD' });
    const b = generateTransactionFingerprint({ ...row, amount: 12.346, currency: 'KWD' });
    expect(a).not.toBe(b);
  });

  it('leaves every two-decimal fingerprint byte for byte as it was', () => {
    for (const [amount, currency] of [
      [42.5, 'EUR'],
      [12.345, 'USD'],
      [1500, 'JPY'],
    ] as const) {
      const before = createHash('sha256')
        .update(
          ['workspace-1', 'ACC-1', '2026-03-02', amount.toFixed(2), currency, 'debit', 'acme store'].join('|'),
        )
        .digest('hex')
        .slice(0, 32);
      expect(generateTransactionFingerprint({ ...row, amount, currency })).toBe(before);
    }
  });
});
