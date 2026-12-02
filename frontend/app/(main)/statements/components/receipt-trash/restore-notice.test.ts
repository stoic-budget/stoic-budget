import { describe, expect, it } from 'vitest';
import type { ReceiptRestoreResult } from '@/app/lib/contracts';
import { type RestoreNoticeLabels, restoreNotice } from './restore-notice';

const labels: RestoreNoticeLabels = {
  restored: 'Receipt restored.',
  expenseBack: 'Expense back.',
  expenseAlreadyBack: 'Expense already back.',
  expenseAlreadyUndone: 'Expense undone earlier, left out.',
  expenseNotRestored: 'Expense not restored: {reason}',
  statementBack: 'Scan back.',
  possibleDuplicate: 'Check for a duplicate.',
};
const reasonText = (code: string) => `[${code}]`;
const result = (overrides: Partial<ReceiptRestoreResult>): ReceiptRestoreResult => ({
  id: 'receipt-1',
  statementRestored: false,
  transactionId: null,
  expenses: [],
  ...overrides,
});

describe('restoreNotice', () => {
  it('says only that the receipt is back when it took no expense', () => {
    expect(restoreNotice(result({}), labels, reasonText)).toEqual({
      lines: ['Receipt restored.'],
      needsAttention: false,
    });
  });

  it('says the expense is back only when it is', () => {
    const notice = restoreNotice(
      result({
        transactionId: 'row-1',
        expenses: [{ auditEventId: 'e1', transactionId: 'row-1', status: 'restored' }],
      }),
      labels,
      reasonText,
    );
    expect(notice.lines).toEqual(['Receipt restored.', 'Expense back.']);
    expect(notice.needsAttention).toBe(false);
  });

  it('names why an expense was not restored, with the server code translated', () => {
    const notice = restoreNotice(
      result({
        expenses: [
          {
            auditEventId: 'e1',
            transactionId: null,
            status: 'not_restored',
            reason: 'RECEIPT_EXPENSE_EXPIRED',
          },
          {
            auditEventId: 'e2',
            transactionId: 'row-2',
            status: 'not_restored',
            reason: 'RECEIPT_EXPENSE_PERIOD_FILED',
          },
        ],
      }),
      labels,
      reasonText,
    );
    expect(notice.lines).toEqual([
      'Receipt restored.',
      'Expense not restored: [RECEIPT_EXPENSE_EXPIRED]',
      'Expense not restored: [RECEIPT_EXPENSE_PERIOD_FILED]',
    ]);
    expect(notice.needsAttention).toBe(true);
  });

  it('does not leave a dangling colon when the refusal came without a reason', () => {
    const notice = restoreNotice(
      result({ expenses: [{ auditEventId: 'e1', transactionId: null, status: 'not_restored' }] }),
      labels,
      reasonText,
    );
    expect(notice.lines[1]).toBe('Expense not restored');
  });

  it('flags an expense left out on purpose, a possible duplicate, and the scan that came back', () => {
    const notice = restoreNotice(
      result({
        statementRestored: true,
        expenses: [
          { auditEventId: 'e1', transactionId: 'row-1', status: 'already_undone' },
          {
            auditEventId: 'e2',
            transactionId: 'row-2',
            status: 'restored',
            possibleDuplicateOf: 'row-9',
          },
          { auditEventId: 'e3', transactionId: 'row-3', status: 'already_back' },
        ],
      }),
      labels,
      reasonText,
    );
    expect(notice.lines).toEqual([
      'Receipt restored.',
      'Expense undone earlier, left out.',
      'Expense back.',
      'Check for a duplicate.',
      'Expense already back.',
      'Scan back.',
    ]);
    expect(notice.needsAttention).toBe(true);
  });
});
