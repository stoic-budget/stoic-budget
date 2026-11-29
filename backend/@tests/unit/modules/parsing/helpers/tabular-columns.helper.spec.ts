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
  const mapping = { date: 0, counterparty: 1, amount: 2 };
  // A stand-in for the parser's date reader.
  const readsDate = (cell: unknown) => /^\d{2}[./]\d{2}[./]\d{4}$/.test(String(cell));
  const headers = (side: string) => ['date', 'description', 'amount', side];
  const rows = [
    ['03/02/2026', 'ACME Store', '45.10', 'debit'],
    ['03/03/2026', 'Member One', '2000.00', 'credit'],
    ['Total', '', '2045.10', 'Total'],
    ['Generated on 03/15/2026 by Example Bank', '', '', 'see terms'],
  ];

  it.each([
    'type',
    'transaction type',
    'dr/cr',
    'debit/credit',
    'debit/credit indicator',
    'direction',
  ])('finds a %s column whose values are sides', header => {
    expect(sideColumn(headers(header), rows, mapping, readsDate)).toBe(3);
  });

  it.each([
    ['тип', 'Дебет', 'Кредит'],
    ['tipo', 'Cargo', 'Abono'],
    ['soll/haben', 'S', 'H'],
    ['debit/credit indicator', 'D', 'C'],
  ])('finds a %s column of %s and %s', (header, out, into) => {
    const sides = [
      ['02.03.2026', 'ACME Store', '45,10', out],
      ['03.03.2026', 'Member One', '2000,00', into],
    ];
    expect(sideColumn(headers(header), sides, mapping, readsDate)).toBe(3);
  });

  it('passes over a type column that says something else', () => {
    const kinds = [['03/02/2026', 'ACME Store', '45.10', 'POS']];
    expect(sideColumn(headers('type'), kinds, mapping, readsDate)).toBeUndefined();
  });

  it('passes over a type column where only some rows say a side', () => {
    const mixed = [
      ['03/02/2026', 'ACME Store', '45.10', 'POS'],
      ['03/03/2026', 'Member One', '2000.00', 'credit'],
      ['03/04/2026', 'Corner Cafe', '3.50', 'debit'],
    ];
    expect(sideColumn(headers('type'), mixed, mapping, readsDate)).toBeUndefined();
  });

  it('passes over sides under a header that is no side column', () => {
    expect(sideColumn(headers('memo'), rows, mapping, readsDate)).toBeUndefined();
  });

  it('passes over an empty column', () => {
    const empty = [['03/02/2026', 'ACME Store', '45.10', '']];
    expect(sideColumn(headers('type'), empty, mapping, readsDate)).toBeUndefined();
  });

  it('passes over letters beside signed amounts: the sign is the side there', () => {
    const signed = [
      ['03/02/2026', 'ACME Store', '-45.10', 'C'],
      ['03/03/2026', 'Member One', '12.00', 'C'],
    ];
    expect(sideColumn(headers('type'), signed, mapping, readsDate)).toBeUndefined();
  });

  it('keeps words beside signed amounts a side column', () => {
    const signed = [
      ['03/02/2026', 'Card Payment Example', '-500.00', 'credit'],
      ['03/03/2026', 'ACME Store', '45.10', 'debit'],
    ];
    expect(sideColumn(headers('type'), signed, mapping, readsDate)).toBe(3);
  });

  it('skips a total whose cell reads as a date', () => {
    const withTotal = [...rows.slice(0, 2), ['Total 03/2026', '', '2045.10', 'Total']];
    expect(sideColumn(headers('type'), withTotal, mapping, () => true)).toBe(3);
  });

  it('judges nothing without transaction rows', () => {
    const notes = [['Total', '', '', 'debit']];
    expect(sideColumn(headers('type'), notes, mapping, readsDate)).toBeUndefined();
  });
});
