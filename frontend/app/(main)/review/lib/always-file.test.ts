import { describe, expect, it } from 'vitest';
import { alwaysFileTarget, otherOpenRows } from './always-file';
import type { ReviewTransactionItem } from './review-inbox-model';

const PAYEE = 'ACME Store';

const row = (overrides: Partial<ReviewTransactionItem> = {}): ReviewTransactionItem => ({
  kind: 'transaction',
  id: 'tx-1',
  date: '2026-10-09',
  counterpartyName: PAYEE,
  paymentPurpose: '',
  payee: null,
  amount: 40,
  currency: 'EUR',
  transactionType: 'expense',
  categoryId: null,
  categoryName: null,
  categorySource: null,
  categoryReason: null,
  statementId: null,
  receiptId: null,
  document: null,
  ...overrides,
});

describe('alwaysFileTarget', () => {
  it('names the payee and direction when the rows share both', () => {
    const rows = [row(), row({ id: 'tx-2', counterpartyName: PAYEE.toUpperCase() })];

    expect(alwaysFileTarget(rows)).toEqual({ counterparty: PAYEE, direction: 'expense' });
  });

  it('offers nothing for several payees or directions', () => {
    expect(alwaysFileTarget([row(), row({ id: 'tx-2', counterpartyName: 'Other Shop' })])).toBeNull();
    expect(alwaysFileTarget([row(), row({ id: 'tx-2', transactionType: 'income' })])).toBeNull();
  });

  it('offers nothing for a payment processor, a different shop every time', () => {
    expect(alwaysFileTarget([row({ counterpartyName: 'PAYPAL *ACMEBOOKS' })])).toBeNull();
  });

  it('offers nothing without rows or a payee', () => {
    expect(alwaysFileTarget([])).toBeNull();
    expect(alwaysFileTarget([row({ counterpartyName: '  ' })])).toBeNull();
  });
});

describe('otherOpenRows', () => {
  it('lists the payee’s other rows, not the ones just approved or another payee’s', () => {
    const items = [
      row({ id: 'tx-1' }),
      row({ id: 'tx-2', counterpartyName: PAYEE.toLowerCase() }),
      row({ id: 'tx-3', counterpartyName: 'Other Shop' }),
    ];

    expect(otherOpenRows(items, PAYEE, new Set(['tx-1']))).toEqual(['tx-2']);
  });
});
