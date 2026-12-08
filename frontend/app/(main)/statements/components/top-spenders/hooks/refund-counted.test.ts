import { describe, expect, it } from 'vitest';
import { asCounted } from './useTopSpendersRecords';

const statement = {
  id: 's1',
  statementDateFrom: '2026-02-01',
  statementDateTo: '2026-02-28',
  totalDebit: 9999,
  totalCredit: 9999,
};
const row = (over: Record<string, unknown>) => ({
  id: 'r',
  statementId: 's1',
  transactionDate: '2026-02-10',
  debit: 0,
  credit: 0,
  transactionType: 'expense',
  category: { name: 'Shopping', type: 'expense' },
  ...over,
});
// One part per row; the day's figures are their sum.
const parts = (rows: Array<Record<string, unknown>>) => {
  const all = asCounted([statement as never], rows as never, []).map(({ part }) => part);
  return [
    [
      all.reduce((sum, part) => sum + Number(part.totalDebit), 0),
      all.reduce((sum, part) => sum + Number(part.totalCredit), 0),
    ],
  ];
};

describe('Top spenders counts the rows, not the statement header', () => {
  it('sums the counted rows of a day and ignores the statement totals', () => {
    expect(parts([row({ id: 'a', debit: 40 }), row({ id: 'b', debit: 10 })])).toEqual([[50, 0]]);
  });

  it('subtracts a refund on a spending category from spending, as the reports do', () => {
    const refund = row({ id: 'c', credit: 15, transactionType: 'income' });
    expect(parts([row({ id: 'a', debit: 50 }), refund])).toEqual([[35, 0]]);
  });

  it('keeps money in on an income category as income', () => {
    const salary = row({
      id: 'd',
      credit: 900,
      transactionType: 'income',
      category: { name: 'Salary', type: 'income' },
    });
    expect(parts([salary])).toEqual([[0, 900]]);
  });

  it('shows a day where only a refund came in as negative spending', () => {
    expect(parts([row({ id: 'e', credit: 20, transactionType: 'income' })])).toEqual([[-20, 0]]);
  });
});

describe('a refund-only day stays negative spending through the record mapper', () => {
  it('maps the part to spending of −20, not +20', async () => {
    const { mapStatementToRecord } = await import('../helpers/top-spenders-mappers');
    const [only] = asCounted(
      [statement as never],
      [row({ id: 'e', credit: 20, transactionType: 'income' })] as never,
      [],
    );
    const record = mapStatementToRecord(only.part as never, 'EUR');
    expect([record.flowType, record.amount]).toEqual(['spend', -20]);
  });
});
