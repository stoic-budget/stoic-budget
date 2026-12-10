import { describe, expect, it } from 'vitest';
import { rowTotals, sumByCurrency } from './currency-sums';

const euros = { currency: 'EUR', credit: 100, debit: 0 };
const tenge = { currency: 'KZT', credit: 0, debit: 5000 };

describe('sumByCurrency', () => {
  it('keeps one sum per currency instead of adding them up', () => {
    expect(
      sumByCurrency([euros, tenge, { currency: 'EUR', debit: 40 }], row => Number(row.debit)),
    ).toEqual([
      { currency: 'EUR', amount: 40 },
      { currency: 'KZT', amount: 5000 },
    ]);
  });

  it('counts a row that names no currency with the rows that do', () => {
    expect(sumByCurrency([euros, { ...euros, currency: null, credit: 1 }], row => Number(row.credit))).toEqual([
      { currency: 'EUR', amount: 101 },
    ]);
  });
});

describe('rowTotals', () => {
  it('says rows in two currencies are mixed and sums each apart', () => {
    expect(rowTotals([euros, tenge])).toMatchObject({
      mixed: true,
      incomes: [
        { currency: 'EUR', amount: 100 },
        { currency: 'KZT', amount: 0 },
      ],
      expenses: [
        { currency: 'EUR', amount: 0 },
        { currency: 'KZT', amount: 5000 },
      ],
    });
  });

  it('answers plain totals for one currency', () => {
    expect(rowTotals([euros, { currency: 'EUR', debit: '2.5' }])).toMatchObject({
      mixed: false,
      income: 100,
      expense: 2.5,
    });
  });
});
