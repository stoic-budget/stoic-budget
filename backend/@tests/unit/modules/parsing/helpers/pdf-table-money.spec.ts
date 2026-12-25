import { mapPdfTableRowsToTransactions } from '@/modules/parsing/helpers/pdf-table.helper';
import { tableRowCurrency } from '@/modules/parsing/helpers/pdf-table-money.helper';

const header = ['Дата', 'Контрагент', 'Назначение', 'Дебет', 'Кредит'];

describe('a PDF table without a currency column', () => {
  it('does not take the currency from a purpose that only mentions one', () => {
    const rows = mapPdfTableRowsToTransactions(
      [
        header,
        ['05.01.2026', 'ACME', 'Оплата по счету USD 100', '50 000,00', ''],
        ['06.01.2026', 'ACME', 'Оплата услуг', '1 000,00', ''],
      ],
      { defaultCurrency: 'KZT' },
    );

    expect(rows.map(row => row.currency)).toEqual(['KZT', 'KZT']);
  });

  it.each(['USD', '100,00 USD', 'EUR -45,90'])('still reads a money cell: %s', cell => {
    const [row] = mapPdfTableRowsToTransactions(
      [header, ['05.01.2026', 'ACME', 'Services', cell, '']],
      { defaultCurrency: 'KZT' },
    );

    expect(row.currency).toBe(cell.match(/USD|EUR/)?.[0]);
  });

  it.each([
    ['KWD', '12.345', 12.345],
    // A comma stays grouping, as everywhere (#1139).
    ['KWD', '12,345', 12345],
    ['EUR', '12,345', 12345],
    ['EUR', '12.345', 12345],
  ])('reads a %s debit "%s" as %s', (currency, cell, debit) => {
    const [row] = mapPdfTableRowsToTransactions(
      [header, ['05.01.2026', 'ACME', 'Services', cell, '']],
      { defaultCurrency: currency },
    );

    expect(row.debit).toBe(debit);
  });
});

describe('a German ledger table without a currency column (#1769)', () => {
  const german = ['Buchungstag', 'Verwendungszweck', 'Soll', 'Haben', 'Saldo'];
  const rows = [
    german,
    ['02.03.2026', 'Kartenzahlung ACME Store', '1.240,50', '', '1.259,50'],
    ['05.03.2026', 'Gehalt Example Employer GmbH', '', '3.200,00', '4.459,50'],
    // The closing line splits so its "4.459,50 EUR" lands in the text column, which then looks
    // like the currency column.
    ['Neuer Kontostand:', '4.459,50 EUR', '', '', ''],
  ];

  it('reads "Soll" as money out and "Haben" as money in, never the running "Saldo"', () => {
    const read = mapPdfTableRowsToTransactions(rows, { defaultCurrency: 'EUR' });

    expect(read.map(row => [row.debit, row.credit])).toEqual([
      [1240.5, undefined],
      [undefined, 3200],
    ]);
  });

  it('keeps the statement currency when the guessed currency cell holds text', () => {
    const read = mapPdfTableRowsToTransactions(rows, { defaultCurrency: 'EUR' });

    expect(read.map(row => row.currency)).toEqual(['EUR', 'EUR']);
  });

  it('takes a mapped cell for a currency only when it holds a code', () => {
    expect(tableRowCurrency(['02.03.2026', 'Kartenzahlung ACME Store'], 1)).toBeUndefined();
    expect(tableRowCurrency(['02.03.2026', 'POS'], 1)).toBeUndefined();
    expect(tableRowCurrency(['02.03.2026', 'gbp'], 1)).toBe('GBP');
    expect(tableRowCurrency(['02.03.2026', '12,00 EUR'], 1)).toBe('EUR');
  });
});
