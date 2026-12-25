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

  it.each(['Buchungstag', 'Buchungsdatum'])(
    'dates a row by its "%s" column, not by the value date printed first',
    heading => {
      const [read] = mapPdfTableRowsToTransactions(
        [
          ['Wertstellung', heading, 'Verwendungszweck', 'Soll', 'Haben'],
          ['03.03.2026', '02.03.2026', 'Kartenzahlung ACME Store', '1.240,50', ''],
        ],
        { defaultCurrency: 'EUR' },
      );

      expect(read.transactionDate.getDate()).toBe(2);
    },
  );

  it('keeps the statement currency when the guessed currency cell holds text', () => {
    const read = mapPdfTableRowsToTransactions(rows, { defaultCurrency: 'EUR' });

    expect(read.map(row => row.currency)).toEqual(['EUR', 'EUR']);
  });

  it('takes a column headed as the currency for any one code, ticker or not, never for text', () => {
    expect(tableRowCurrency(['02.03.2026', 'Kartenzahlung ACME Store'], 1)).toBeUndefined();
    expect(tableRowCurrency(['02.03.2026', 'gbp'], 1)).toBe('GBP');
    expect(tableRowCurrency(['02.03.2026', 'UGX'], 1)).toBe('UGX');
    expect(tableRowCurrency(['02.03.2026', 'USDT'], 1)).toBe('USDT');
    expect(tableRowCurrency(['02.03.2026', '12,00 GBP'], 1)).toBe('GBP');
  });

  it('takes a code from other cells only when it is an ISO code beside a figure or alone', () => {
    expect(tableRowCurrency(['02.03.2026', 'POS', '12,00'])).toBeUndefined();
    expect(tableRowCurrency(['02.03.2026', 'top', '12,00'])).toBeUndefined();
    expect(tableRowCurrency(['02.03.2026', '37 000 UGX'])).toBe('UGX');
    expect(tableRowCurrency(['02.03.2026', '12,00 GBP'])).toBe('GBP');
    expect(tableRowCurrency(['02.03.2026', 'usd'])).toBe('USD');
  });
});

describe('a PDF table with a currency column', () => {
  it('keeps every code the column names, UGX, XOF and tickers included', () => {
    const rows = mapPdfTableRowsToTransactions(
      [
        ['Дата', 'Контрагент', 'Валюта', 'Дебет', 'Кредит'],
        ['05.01.2026', 'ACME', 'USD', '100,00', ''],
        ['06.01.2026', 'ACME', 'UGX', '37 000,00', ''],
        ['07.01.2026', 'ACME', 'USDT', '50,00', ''],
        ['08.01.2026', 'ACME', 'XOF', '6 000,00', ''],
      ],
      { defaultCurrency: 'KZT' },
    );

    expect(rows.map(row => row.currency)).toEqual(['USD', 'UGX', 'USDT', 'XOF']);
  });
});
