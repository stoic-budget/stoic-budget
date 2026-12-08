import { describe, expect, it } from 'vitest';
import { mapTransactionToRecord } from '../../top-merchants/helpers/top-merchants-mappers';
import { mapTransactionToCategoryRecord } from './top-categories-mappers';

const meta = { statementDateFrom: '2026-02-01', statementDateTo: '2026-02-28', status: 'completed' };
const money = (over: Record<string, unknown>) => ({
  id: 'tx-1',
  transactionDate: '2026-02-20',
  debit: 0,
  credit: 0,
  amount: 0,
  transactionType: 'expense',
  counterpartyName: 'ACME Store',
  category: { name: 'Shopping', type: 'expense' },
  currency: 'EUR',
  ...over,
});
const refund = money({ credit: 30, amount: 30, transactionType: 'income' });

describe('a refund takes spending off, as the reports count it', () => {
  it('categories: money in on an expense category is negative spending', () => {
    const record = mapTransactionToCategoryRecord(refund as never, meta as never, 'EUR');
    expect([record?.flowType, record?.amount]).toEqual(['spend', -30]);
  });

  it('payees: the same refund lowers what was spent at the payee', () => {
    const record = mapTransactionToRecord(refund as never, meta as never, 'EUR');
    expect([record?.flowType, record?.amount]).toEqual(['spend', -30]);
  });

  it('money in on an income category stays income', () => {
    const salary = money({ ...refund, category: { name: 'Salary', type: 'income' } });
    const record = mapTransactionToCategoryRecord(salary as never, meta as never, 'EUR');
    expect([record?.flowType, record?.amount]).toEqual(['income', 30]);
  });

  it('a purchase stays positive spending', () => {
    const purchase = money({ debit: 200, amount: -200 });
    const record = mapTransactionToCategoryRecord(purchase as never, meta as never, 'EUR');
    expect([record?.flowType, record?.amount]).toEqual(['spend', 200]);
  });
});

describe('a refund needs a money-in row, and a negative base keeps the comparison honest', () => {
  it('an expense row with only a credit is not a refund', () => {
    const odd = money({ credit: 30, amount: 30, transactionType: 'expense' });
    const record = mapTransactionToCategoryRecord(odd as never, meta as never, 'EUR');
    expect(record?.flowType).toBe('income');
  });

  it('no category type is not a refund: the row stays income', () => {
    const untyped = money({ ...refund, category: { name: 'Shopping' } });
    const record = mapTransactionToCategoryRecord(untyped as never, meta as never, 'EUR');
    expect([record?.flowType, record?.amount]).toEqual(['income', 30]);
  });

  it('a rise from a negative base reads as a rise', async () => {
    const { getComparisonDelta } = await import('../../shared-analytics.utils');
    expect(getComparisonDelta(50, -100)).toEqual({ delta: 150, percentage: 150, trend: 'up' });
  });
});
