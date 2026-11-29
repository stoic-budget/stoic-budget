import {
  descriptionAsPayee,
  mostCommonCurrency,
  sideColumn,
} from '@/modules/parsing/helpers/tabular-columns.helper';

describe('descriptionAsPayee', () => {
  it('reads a lone Description column as the payee', () => {
    expect(descriptionAsPayee(['date', 'description', 'amount'], { date: 0, purpose: 1, amount: 2 })).toEqual({
      date: 0,
      counterparty: 1,
      amount: 2,
    });
  });

  it('keeps a description as purpose when the file names the payee', () => {
    const mapping = { date: 0, counterparty: 1, purpose: 2, amount: 3 };
    expect(descriptionAsPayee(['date', 'payee', 'description', 'amount'], mapping)).toBe(mapping);
  });

  it('keeps a payment purpose a purpose', () => {
    const mapping = { date: 0, purpose: 1, amount: 2 };
    expect(descriptionAsPayee(['дата', 'назначение платежа', 'сумма'], mapping)).toBe(mapping);
  });
});

describe('mostCommonCurrency', () => {
  it('names the currency most rows carry', () => {
    expect(mostCommonCurrency([{ currency: 'EUR' }, { currency: 'USD' }, { currency: 'EUR' }])).toBe('EUR');
  });

  it('has nothing to say without rows', () => {
    expect(mostCommonCurrency([])).toBeNull();
  });
});

describe('sideColumn', () => {
  const rows = [
    ['03/02/2026', 'ACME Store', '45.10', 'debit'],
    ['03/03/2026', 'Member One', '2000.00', 'credit'],
    ['', 'Total', '2045.10', ''],
  ];

  it.each([
    'type',
    'transaction type',
    'dr/cr',
    'debit/credit',
    'direction',
  ])('finds a %s column whose values are sides', header => {
    expect(sideColumn(['date', 'description', 'amount', header], rows)).toBe(3);
  });

  it('passes over a type column that says something else', () => {
    const kinds = [['03/02/2026', 'ACME Store', '45.10', 'POS']];
    expect(sideColumn(['date', 'description', 'amount', 'type'], kinds)).toBeUndefined();
  });

  it('passes over sides under a header that is no side column', () => {
    expect(sideColumn(['date', 'description', 'amount', 'memo'], rows)).toBeUndefined();
  });

  it('passes over an empty column', () => {
    expect(sideColumn(['date', 'description', 'amount', 'type'], [['03/02/2026', 'ACME Store', '45.10', '']])).toBeUndefined();
  });
});
