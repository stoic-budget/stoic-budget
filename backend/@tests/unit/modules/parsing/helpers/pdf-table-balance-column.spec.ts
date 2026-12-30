import { mapPdfTableRowsToTransactions } from '@/modules/parsing/helpers/pdf-table.helper';

const sides = (rows: string[][]) =>
  mapPdfTableRowsToTransactions(rows, { defaultCurrency: 'KZT' }).map(row => [
    row.debit,
    row.credit,
  ]);

describe('a PDF table with a running balance column', () => {
  it('reads the amount, not the balance, beside a "Balance" heading', () => {
    expect(
      sides([
        ['Date', 'Description', 'Amount', 'Balance'],
        ['05.11.2025', 'ACME Cafe', '300.00', '9700.00'],
        ['06.11.2025', 'ACME Store', '12000.00', '-2300.00'],
      ]),
    ).toEqual([
      [300, undefined],
      [12000, undefined],
    ]);
  });

  it('reads the amount, not the balance, beside "Остаток"', () => {
    expect(
      sides([
        ['Дата', 'Описание', 'Сумма', 'Остаток'],
        ['05.11.2025', 'ACME Cafe', '300,00', '9 700,00'],
        ['06.11.2025', 'ACME Store', '1 200,00', '8 500,00'],
      ]),
    ).toEqual([
      [300, undefined],
      [1200, undefined],
    ]);
  });

  it('still reads the amount beside "Остаток на счёте"', () => {
    expect(
      sides([
        ['Дата', 'Описание', 'Сумма', 'Остаток на счёте'],
        ['05.11.2025', 'ACME Cafe', '300,00', '9 700,00'],
      ]),
    ).toEqual([[300, undefined]]);
  });

  it('still reads debit and credit columns beside the balance', () => {
    expect(
      sides([
        ['Дата', 'Описание', 'Дебет', 'Кредит', 'Сальдо'],
        ['05.11.2025', 'ACME Cafe', '300,00', '', '9 700,00'],
        ['06.11.2025', 'Example Employer', '', '50 000,00', '59 700,00'],
      ]),
    ).toEqual([
      [300, undefined],
      [undefined, 50000],
    ]);
  });

  it('keeps a debit or credit heading that names the balance a debit or credit', () => {
    expect(
      sides([
        ['Дата', 'Описание', 'Списание с баланса', 'Зачисление на баланс', 'Остаток'],
        ['05.11.2025', 'ACME Cafe', '300,00', '', '9 700,00'],
        ['06.11.2025', 'Example Employer', '', '50 000,00', '59 700,00'],
      ]),
    ).toEqual([
      [300, undefined],
      [undefined, 50000],
    ]);
  });

  it('reads an amount with one decimal or a code as an amount, not a document number', () => {
    expect(
      sides([
        ['Date', 'Description', 'Amount', 'Balance'],
        ['05.11.2025', 'ACME Cafe', '12000.5 KZT', '9700.00 KZT'],
        ['06.11.2025', 'ACME Store', '13000.5 KZT', '-3300.50 KZT'],
      ]),
    ).toEqual([
      [12000.5, undefined],
      [13000.5, undefined],
    ]);
  });

  it('adds no balance figure or repeated heading to the purpose of the row above', () => {
    const header = ['Date', 'Description', 'Amount', 'Balance'];
    const rows = mapPdfTableRowsToTransactions(
      [
        header,
        ['05.11.2025', 'ACME Cafe', '300.00', '9700.00'],
        ['', 'Example City', '', '9700.00'],
        header,
        ['06.11.2025', 'ACME Store', '120.00', '9580.00'],
      ],
      { defaultCurrency: 'KZT' },
    );

    expect(rows.map(row => row.paymentPurpose)).toEqual(['ACME Cafe', 'ACME Store']);
  });

  it('keeps a description that ends in a short date out of the money', () => {
    expect(
      sides([
        ['Дата', 'Описание', 'Сумма'],
        ['05.11.2025', 'ACME Cafe', '300,00'],
        ['06.11.2025', 'Счет 123456 от 05.11', '200,00'],
        ['07.11.2025', 'Taxi', '150,00'],
      ]),
    ).toEqual([
      [300, undefined],
      [200, undefined],
      [150, undefined],
    ]);
  });

  it.each([
    ['whole figures', ['1500', '20000', '2500']],
    ['a currency sign', ['1500,00 ₸', '20000,00 ₸', '2500,00 ₸']],
  ])('never takes the amount column for the document column, with %s', (_, amounts) => {
    expect(
      sides([
        ['Дата', 'Описание', 'Сумма', 'Остаток'],
        ['05.11.2025', 'ACME Cafe', amounts[0], '150000'],
        ['06.11.2025', 'ACME Store', amounts[1], '130000'],
        ['07.11.2025', 'Taxi', amounts[2], '127500'],
      ]),
    ).toEqual([
      [1500, undefined],
      [20000, undefined],
      [2500, undefined],
    ]);
  });

  it('keeps a whole "Paid in" figure beside "Paid out" and the balance', () => {
    expect(
      sides([
        ['Date', 'Description', 'Paid out', 'Paid in', 'Balance'],
        ['05.11.2025', 'ACME Cafe', '300', '', '9700'],
        ['06.11.2025', 'Example Employer', '', '50000', '59700'],
        ['07.11.2025', 'Taxi', '150', '', '59550'],
      ]),
    ).toEqual([
      [300, undefined],
      [undefined, 50000],
      [150, undefined],
    ]);
  });

  it('reads a lone "Изменение баланса" column as the money, as before', () => {
    expect(
      sides([
        ['Дата', 'Описание', 'Изменение баланса'],
        ['05.11.2025', 'ACME Cafe', '300,00'],
      ]),
    ).toEqual([[300, undefined]]);
  });
});
