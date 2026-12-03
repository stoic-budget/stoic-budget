import {
  MAX_RECEIPT_TRASH_DAYS,
  receiptPurgeDate,
  receiptTrashTtlDays,
} from '../../../../src/modules/receipts/receipt-trash-ttl';

describe('receiptTrashTtlDays', () => {
  it('is 30 days when nothing is set, or the value is not a positive number', () => {
    expect(receiptTrashTtlDays({})).toBe(30);
    for (const value of ['', 'abc', '0', '-5']) {
      expect(receiptTrashTtlDays({ STORAGE_TRASH_TTL_DAYS: value })).toBe(30);
    }
  });

  it('takes the configured days up to the audit retention', () => {
    expect(receiptTrashTtlDays({ STORAGE_TRASH_TTL_DAYS: '90' })).toBe(90);
    expect(receiptTrashTtlDays({ STORAGE_TRASH_TTL_DAYS: String(MAX_RECEIPT_TRASH_DAYS) })).toBe(
      MAX_RECEIPT_TRASH_DAYS,
    );
  });

  it('never goes past what audit events are kept (365 days), so a restore can still undo the expense', () => {
    expect(MAX_RECEIPT_TRASH_DAYS).toBeLessThan(365);
    expect(receiptTrashTtlDays({ STORAGE_TRASH_TTL_DAYS: '365' })).toBe(MAX_RECEIPT_TRASH_DAYS);
    expect(receiptTrashTtlDays({ STORAGE_TRASH_TTL_DAYS: '3650' })).toBe(MAX_RECEIPT_TRASH_DAYS);
  });
});

describe('receiptPurgeDate', () => {
  it('is the delete time plus the days', () => {
    expect(receiptPurgeDate(new Date('2026-12-01T10:00:00Z'), 30).toISOString()).toBe(
      '2026-12-31T10:00:00.000Z',
    );
  });
});
