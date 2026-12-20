import { describe, expect, it } from 'vitest';
import { transactionItem } from '@/app/test/fixtures/contracts';
import { fromStatementTransaction, mapApiRecordToTransaction } from './transactionMapper';

describe('mapApiRecordToTransaction', () => {
  const row = {
    id: 'row-1',
    transactionDate: '2026-11-02',
    counterpartyName: 'ACME Store - Wireless Buds',
    paymentPurpose: 'Wireless Buds',
    debit: 89,
  };

  it('keeps the row’s comment, which the drawer’s Comment field starts from', () => {
    expect(mapApiRecordToTransaction({ ...row, comments: 'Paid in cash · Holiday' }).comments).toBe(
      'Paid in cash · Holiday',
    );
  });

  it('reads a row without a comment as none', () => {
    expect(mapApiRecordToTransaction(row).comments).toBeNull();
  });

  it('keeps the row’s payee, which the drawer’s Payee field shows', () => {
    const payee = { id: 'payee-1', name: 'Cold Storage' };
    expect(mapApiRecordToTransaction({ ...row, payee }).payee).toEqual(payee);
  });
});

describe('a list row mapped for the drawer', () => {
  // The drawer offers Undo split only on a row that still carries its group.
  it('keeps the split group and index of a split part', () => {
    const part = { ...transactionItem({ id: 'part-2' }), splitGroupId: 'group-1', splitIndex: 1 };

    const opened = mapApiRecordToTransaction(fromStatementTransaction(part));

    expect(opened.splitGroupId).toBe(part.splitGroupId);
    expect(opened.splitIndex).toBe(part.splitIndex);
  });

  it('keeps the payee the list sent, so the drawer can show and file it', () => {
    const payee = { id: 'payee-1', name: 'ACME Store' };
    const listed = { ...transactionItem({ id: 'paid' }), payee };

    expect(mapApiRecordToTransaction(fromStatementTransaction(listed)).payee).toEqual(payee);
  });

  it('reads a row without a payee as none', () => {
    const opened = mapApiRecordToTransaction(fromStatementTransaction(transactionItem({ id: 'bare' })));

    expect(opened.payee).toBeNull();
  });

  it('leaves a row nobody split without a group', () => {
    const opened = mapApiRecordToTransaction(fromStatementTransaction(transactionItem({ id: 'whole' })));

    expect(opened.splitGroupId ?? null).toBeNull();
  });
});
