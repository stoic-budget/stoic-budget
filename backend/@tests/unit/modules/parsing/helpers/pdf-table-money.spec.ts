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

  it.each(['100,00 USD', 'EUR -45,90', '100,00 usd'])('still reads a money cell: %s', cell => {
    const [row] = mapPdfTableRowsToTransactions(
      [header, ['05.01.2026', 'ACME', 'Services', cell, '']],
      { defaultCurrency: 'KZT' },
    );

    expect(row.currency).toBe(cell.toUpperCase().match(/USD|EUR/)?.[0]);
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
    expect(tableRowCurrency(['02.03.2026', 'Kartenzahlung ACME Store'], { currency: 1 })).toBeUndefined();
    expect(tableRowCurrency(['02.03.2026', 'gbp'], { currency: 1 })).toBe('GBP');
    expect(tableRowCurrency(['02.03.2026', 'UGX'], { currency: 1 })).toBe('UGX');
    expect(tableRowCurrency(['02.03.2026', 'USDT'], { currency: 1 })).toBe('USDT');
    // A figure in that column is another amount, in its own currency: not the row's.
    expect(tableRowCurrency(['02.03.2026', '12,00 GBP'], { currency: 1 })).toBeUndefined();
    // Digits alone name no currency.
    expect(tableRowCurrency(['02.03.2026', '900'], { currency: 1 })).toBeUndefined();
  });

  it('takes a code from a money cell only when it is an ISO code beside a figure', () => {
    expect(tableRowCurrency(['POS'], { debit: 0 })).toBeUndefined();
    expect(tableRowCurrency(['top'], { debit: 0 })).toBeUndefined();
    expect(tableRowCurrency(['37 000 UGX'], { debit: 0 })).toBe('UGX');
    expect(tableRowCurrency(['12,00 GBP'], { debit: 0 })).toBe('GBP');
    expect(tableRowCurrency(['5,00 gbp'], { debit: 0 })).toBe('GBP');
    // A lone code outside the currency column is a word: "TRY" or "ALL" in a description.
    expect(tableRowCurrency(['usd'], { debit: 0 })).toBeUndefined();
    expect(tableRowCurrency(['TRY'], { debit: 0 })).toBeUndefined();
    // A word before a number is no amount in a currency: "Top 5", "All 3".
    expect(tableRowCurrency(['Top 5'], { debit: 0 })).toBeUndefined();
    expect(tableRowCurrency(['All 3'], { debit: 0 })).toBeUndefined();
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

describe('a PDF table whose money cells carry their code (#1769)', () => {
  const sides = (rows: string[][], defaultCurrency: string) =>
    mapPdfTableRowsToTransactions(rows, { defaultCurrency }).map(row => [
      row.debit,
      row.credit,
      row.currency,
    ]);

  it.each([
    ['no', ''],
    ['a GBP', 'GBP'],
  ])('reads an Amount column of "12.00 GBP" cells as money, with %s default', (_, fallback) => {
    const rows = [
      ['Date', 'Description', 'Amount'],
      ['02.03.2026', 'ACME Store', '12.00 GBP'],
      ['03.03.2026', 'Example Cafe', '4.50 GBP'],
      ['04.03.2026', 'Example Books', '20.00 GBP'],
    ];

    expect(sides(rows, fallback)).toEqual([
      [12, undefined, 'GBP'],
      [4.5, undefined, 'GBP'],
      [20, undefined, 'GBP'],
    ]);
  });

  it('books "Paid in" with GBP cells as money in, "Paid out" as money out', () => {
    const rows = [
      ['Date', 'Description', 'Paid out', 'Paid in'],
      ['02.03.2026', 'ACME Store', '12.00 GBP', ''],
      ['03.03.2026', 'Example Employer', '', '2,100.00 GBP'],
      ['04.03.2026', 'Example Cafe', '4.50 GBP', ''],
    ];

    expect(sides(rows, 'GBP')).toEqual([
      [12, undefined, 'GBP'],
      [undefined, 2100, 'GBP'],
      [4.5, undefined, 'GBP'],
    ]);
  });

  it('reads a code written in lower case beside a figure: "5,00 gbp" is GBP', () => {
    const rows = [
      ['Date', 'Description', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', '5,00 gbp', ''],
      ['03.03.2026', 'ACME Store', '5,00 GBP', ''],
    ];

    expect(sides(rows, 'KZT')).toEqual([
      [5, undefined, 'GBP'],
      [5, undefined, 'GBP'],
    ]);
  });
});

describe('a PDF table column of lone codes without a currency heading', () => {
  const currencies = (rows: string[][]) =>
    mapPdfTableRowsToTransactions(rows, { defaultCurrency: 'EUR' }).map(row => row.currency);

  it('reads a column holding only codes as the currency column', () => {
    const rows = [
      ['Date', 'Description', 'Ccy', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', 'USD', '12,00', ''],
      ['03.03.2026', 'ACME Store', '', '5,00', ''],
      ['04.03.2026', 'ACME Store', 'GBP', '7,00', ''],
    ];

    expect(currencies(rows)).toEqual(['USD', 'EUR', 'GBP']);
  });

  it('takes no currency from a column that also holds a word: "TRY", "ALL", "TOP" beside "POS"', () => {
    const rows = [
      ['Date', 'Description', 'Type', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', 'TRY', '12,00', ''],
      ['03.03.2026', 'ACME Store', 'ALL', '', '5,00'],
      ['04.03.2026', 'ACME Store', 'TOP', '7,00', ''],
      ['05.03.2026', 'ACME Store', 'POS', '7,00', ''],
    ];

    expect(currencies(rows)).toEqual(['EUR', 'EUR', 'EUR', 'EUR']);
  });

  it('takes no currency from one lone word in an otherwise blank column', () => {
    const rows = [
      ['Date', 'Description', 'Note', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', 'TRY', '12,00', ''],
      ['03.03.2026', 'ACME Store', '', '5,00', ''],
    ];

    expect(currencies(rows)).toEqual(['EUR', 'EUR']);
  });

  it('takes no currency from a description that is one upper-case word', () => {
    const rows = [
      ['Date', 'Description', 'Debit', 'Credit'],
      ['02.03.2026', 'TRY', '12,00', ''],
      ['03.03.2026', 'ACME Store', '5,00', ''],
    ];

    expect(currencies(rows)).toEqual(['EUR', 'EUR']);
  });
});

describe('a PDF table currency column written as a sign or a word', () => {
  it.each([
    ['US$', 'USD'],
    ['₸', 'KZT'],
    ['тенге', 'KZT'],
    ['€', 'EUR'],
  ])('reads "%s" as %s', (cell, code) => {
    const [row] = mapPdfTableRowsToTransactions(
      [
        ['Дата', 'Контрагент', 'Валюта', 'Дебет', 'Кредит'],
        ['05.01.2026', 'ACME', cell, '100,00', ''],
      ],
      { defaultCurrency: 'GBP' },
    );

    expect(row.currency).toBe(code);
  });

  it('leaves a bare "$" to the statement: it could be any dollar', () => {
    expect(tableRowCurrency(['05.01.2026', '$'], { currency: 1 })).toBeUndefined();
  });
});

describe('a PDF table row takes the currency of the amount saved (#1769)', () => {
  const read = (rows: string[][]) =>
    mapPdfTableRowsToTransactions(rows, { defaultCurrency: 'KZT' }).map(row => [
      row.debit,
      row.currency,
    ]);

  it.each(['Сумма операции', 'Сумма в валюте операции', 'Original amount'])(
    'never takes it from the "%s" column beside the debit',
    heading => {
      const rows = [
        ['Дата', 'Описание', heading, 'Расход', 'Приход'],
        ['02.03.2026', 'ACME Store', '12,00 GBP', '8 100,00', ''],
        ['03.03.2026', 'ACME Store', '500,00 TRY', '6 200,00 KZT', ''],
      ];

      expect(read(rows)).toEqual([
        [8100, 'KZT'],
        [6200, 'KZT'],
      ]);
    },
  );

  it('books a debit beside an "Original amount" as money out only, in the statement currency', () => {
    const rows = [
      ['Date', 'Description', 'Original amount', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', '12.00 GBP', '13.90', ''],
    ];

    expect(mapPdfTableRowsToTransactions(rows, { defaultCurrency: 'EUR' })[0]).toMatchObject({
      debit: 13.9,
      credit: undefined,
      currency: 'EUR',
    });
  });

  it('reads "Приход" as the money-in side, not the foreign amount before it', () => {
    const [row] = mapPdfTableRowsToTransactions(
      [
        ['Дата', 'Описание', 'Сумма операции', 'Расход', 'Приход'],
        ['02.03.2026', 'ACME Store', '12,00 GBP', '', '8 100,00'],
      ],
      { defaultCurrency: 'KZT' },
    );

    expect([row.debit, row.credit, row.currency]).toEqual([undefined, 8100, 'KZT']);
  });

  it('keeps the code of the amount cell over a currency column naming another', () => {
    const rows = [
      ['Date', 'Description', 'Original currency', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', 'GBP', '13.90 EUR', ''],
    ];

    expect(read(rows)).toEqual([[13.9, 'EUR']]);
  });

  it('takes the code of the side holding the amount, not of a zero beside it', () => {
    const rows = [
      ['Date', 'Description', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', '0,00 KZT', '12,00 GBP'],
    ];

    expect(mapPdfTableRowsToTransactions(rows)[0].currency).toBe('GBP');
  });
});

describe('a PDF table over two pages (#1769)', () => {
  it.each(['Вал.', 'Ccy', 'Währung'])(
    'still reads the "%s" column when page 2 repeats the header',
    heading => {
      const header = ['Дата', 'Описание', heading, 'Расход', 'Приход'];
      const rows = mapPdfTableRowsToTransactions(
        [
          header,
          ['02.03.2026', 'ACME Store', 'USD', '5,00', ''],
          header,
          ['03.03.2026', 'ACME Store', 'USD', '7,00', ''],
        ],
        { defaultCurrency: 'KZT' },
      );

      expect(rows.map(row => row.currency)).toEqual(['USD', 'USD']);
    },
  );
});

describe('a PDF table row with no amount (#2210)', () => {
  const read = (rows: string[][]) =>
    mapPdfTableRowsToTransactions(rows, { defaultCurrency: 'KZT' }).map(row => [
      row.debit,
      row.credit,
    ]);
  const spent = ['05.11.2025', 'ACME', 'ACME Cafe', '300,00', ''];

  it('does not read the date as the amount when debit and credit are empty', () => {
    expect(read([header, spent, ['06.11.2025', 'ACME', 'ACME Store', '', '']])).toEqual([
      [300, undefined],
      [undefined, undefined],
    ]);
  });

  it('does not read the document number or the balance as the amount', () => {
    const withDocument = ['Дата', 'Документ', 'Назначение', 'Дебет', 'Кредит', 'Остаток'];
    expect(
      read([
        withDocument,
        ['05.11.2025', '100001', 'ACME Cafe', '300,00', '', '9 700,00'],
        ['06.11.2025', '100002', 'ACME Store', '', '', '9 700,00'],
      ]),
    ).toEqual([
      [300, undefined],
      [undefined, undefined],
    ]);
  });

  it('does not read a number in the text as the amount', () => {
    expect(
      read([
        ['Дата', 'Контрагент', 'Назначение'],
        ['05.11.2025', 'ACME 24', 'Order 12345'],
      ]),
    ).toEqual([[undefined, undefined]]);
  });
});
