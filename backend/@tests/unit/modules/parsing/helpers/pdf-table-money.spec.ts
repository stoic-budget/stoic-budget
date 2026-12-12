import { mapPdfTableRowsToTransactions } from '@/modules/parsing/helpers/pdf-table.helper';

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
