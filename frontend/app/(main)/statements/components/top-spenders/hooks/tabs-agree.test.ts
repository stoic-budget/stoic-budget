import { describe, expect, it } from 'vitest';
import { mapTransactionToCategoryRecord } from '../../top-categories/helpers/top-categories-mappers';
import { mapTransactionToRecord } from '../../top-merchants/helpers/top-merchants-mappers';
import { mapStatementToRecord } from '../helpers/top-spenders-mappers';
import { asCounted } from './useTopSpendersRecords';

const statement = {
  id: 's1',
  statementDateFrom: '2026-02-01',
  statementDateTo: '2026-02-28',
  status: 'completed',
  bankName: 'ACME Bank',
  currency: 'EUR',
  totalDebit: 9999,
  totalCredit: 9999,
};
const tx = (over: Record<string, unknown>) => ({
  id: 't',
  statementId: 's1',
  transactionDate: '2026-02-10',
  debit: 0,
  credit: 0,
  amount: 0,
  transactionType: 'expense',
  counterpartyName: 'ACME Store',
  category: { name: 'Shopping', type: 'expense' },
  currency: 'EUR',
  ...over,
});
const rows = [
  tx({ id: 'a', debit: 40, amount: -40 }),
  tx({ id: 'b', credit: 15, amount: 15, transactionType: 'income' }),
  tx({ id: 'c', credit: 900, amount: 900, transactionType: 'income', category: { name: 'Salary', type: 'income' } }),
];
const totals = (records: Array<{ flowType: string; amount: number } | null>) => {
  const sum = (flow: string) =>
    records.filter(r => r?.flowType === flow).reduce((s, r) => s + (r?.amount ?? 0), 0);
  return { spend: sum('spend'), income: sum('income') };
};

describe('the three Top tabs add up the same confirmed rows to the same figures', () => {
  const expected = { spend: 25, income: 900 };

  it('categories', () => {
    const records = rows.map(r => mapTransactionToCategoryRecord(r as never, statement as never, 'EUR'));
    expect(totals(records)).toEqual(expected);
  });

  it('payees', () => {
    const records = rows.map(r => mapTransactionToRecord(r as never, statement as never, 'EUR'));
    expect(totals(records)).toEqual(expected);
  });

  it('spenders', () => {
    const records = asCounted([statement as never], rows as never, []).map(({ part }) =>
      mapStatementToRecord(part as never, 'EUR'),
    );
    expect(totals(records)).toEqual(expected);
  });
});

describe('rows the tabs once read differently now agree', () => {
  const manual = tx({ id: 'm', statementId: null, debit: 40, amount: -40 });
  const withReceipt = tx({ id: 'w', debit: 40, amount: -40 });
  const receipt = { id: 'rc', status: 'approved', transactionId: 'w', parsedData: { amount: 35, currency: 'EUR' } };

  it('a manual row counts in spenders as in categories', () => {
    const [part] = asCounted([statement as never], [manual] as never, []);
    expect(mapStatementToRecord(part.part as never, 'EUR').amount).toBe(40);
  });

  it('a row with an approved receipt is counted from the row in spenders too', () => {
    const [part] = asCounted([statement as never], [withReceipt] as never, [receipt as never]);
    expect(mapStatementToRecord(part.part as never, 'EUR').amount).toBe(40);
  });

  it('a row that carries only its signed amount counts', () => {
    const only = tx({ id: 'o', amount: -30 });
    const [part] = asCounted([statement as never], [only] as never, []);
    expect(mapStatementToRecord(part.part as never, 'EUR').amount).toBe(30);
  });
});
