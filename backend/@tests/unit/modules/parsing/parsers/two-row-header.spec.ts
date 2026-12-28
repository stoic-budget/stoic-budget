import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as xlsx from 'xlsx';
import type { ParsedTransaction } from '@/modules/parsing/interfaces/parsed-statement.interface';
import { CsvParser } from '@/modules/parsing/parsers/csv.parser';
import { ExcelParser } from '@/modules/parsing/parsers/excel.parser';

/** The rows of #1772: three debits and two credits. */
const ROWS: [string, string, number | '', number | ''][] = [
  ['02.03.2026', 'ACME Store purchase', 41, ''],
  ['03.03.2026', 'Salary', '', 2100],
  ['04.03.2026', 'Example Cafe', 13.5, ''],
  ['05.03.2026', 'Refund ACME Store', '', 16],
  ['06.03.2026', 'Rent Member One', 810, ''],
];

const TWO_ROW_HEADER = [
  ['Booking date', 'Description', 'Amount (EUR)', ''],
  ['', '', 'Debit', 'Credit'],
];
const ONE_ROW_HEADER = [['Booking date', 'Description', 'Debit (EUR)', 'Credit (EUR)']];

const money = (transactions: ParsedTransaction[]) =>
  transactions.map(t => ({
    day: t.transactionDate.getDate(),
    debit: t.debit ?? null,
    credit: t.credit ?? null,
  }));

describe('a header in two rows (#1772)', () => {
  let dir: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'two-row-header-'));
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const workbook = (name: string, rows: unknown[][], merges: xlsx.Range[] = []) => {
    const sheet = xlsx.utils.aoa_to_sheet(rows);
    sheet['!merges'] = merges;
    const book = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(book, sheet, 'Statement');
    const filePath = path.join(dir, name);
    xlsx.writeFile(book, filePath);
    return filePath;
  };

  const csvFile = (name: string, rows: unknown[][]) => {
    const filePath = path.join(dir, name);
    fs.writeFileSync(filePath, rows.map(row => row.join(',')).join('\n'), 'utf-8');
    return filePath;
  };

  it('reads an XLSX with "Amount" merged over Debit | Credit as its one-row twin', async () => {
    const twoRows = await new ExcelParser().parse(
      workbook('two-rows.xlsx', [...TWO_ROW_HEADER, ...ROWS], [
        // "Amount (EUR)" over two columns, the other headings over two rows.
        { s: { r: 0, c: 2 }, e: { r: 0, c: 3 } },
        { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
        { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
      ]),
    );
    const oneRow = await new ExcelParser().parse(
      workbook('one-row.xlsx', [...ONE_ROW_HEADER, ...ROWS]),
    );

    expect(money(twoRows.transactions)).toEqual([
      { day: 2, debit: 41, credit: null },
      { day: 3, debit: null, credit: 2100 },
      { day: 4, debit: 13.5, credit: null },
      { day: 5, debit: null, credit: 16 },
      { day: 6, debit: 810, credit: null },
    ]);
    expect(twoRows.transactions).toEqual(oneRow.transactions);
    // The sub-header is no data line, and the file says which side each amount is on.
    expect(twoRows.dataLines).toBe(5);
    expect(twoRows.checks).toBeUndefined();
    // "Amount (EUR)" above still states the currency.
    expect(twoRows.metadata.currency).toBe('EUR');
  });

  it('reads the same two-row header in a CSV', async () => {
    const twoRows = await new CsvParser().parse(csvFile('two-rows.csv', [...TWO_ROW_HEADER, ...ROWS]));
    const oneRow = await new CsvParser().parse(csvFile('one-row.csv', [...ONE_ROW_HEADER, ...ROWS]));

    expect(money(twoRows.transactions)).toEqual(money(oneRow.transactions));
    expect(twoRows.transactions.filter(t => t.debit)).toHaveLength(3);
    expect(twoRows.transactions.filter(t => t.credit)).toHaveLength(2);
    expect(twoRows.dataLines).toBe(5);
    // The upper row now sits above the header, so its "(EUR)" is seen. A CSV
    // reads no currency from its header row itself, as before (#675).
    expect(twoRows.metadata.currency).toBe('EUR');
    expect(oneRow.metadata.currency).toBe('');
    // The layout key a wallet is matched by stays the upper row's, as before.
    expect(twoRows.metadata.rawHeader).toBe('booking date description amount (eur)');
  });

  it('keeps the layout key and locale of a CSV whose full header is the lower row', async () => {
    // Before, the lower row was read as the header: its text stays the key.
    const parsed = await new CsvParser().parse(
      csvFile('hint-full.csv', [
        ['', '', 'Amount (EUR)', ''],
        ['Date', 'Description', 'Debit', 'Credit'],
        ...ROWS,
      ]),
    );

    expect(parsed.transactions.filter(t => t.credit)).toHaveLength(2);
    expect(parsed.metadata.rawHeader).toBe('date description debit credit');
    expect(parsed.metadata.normalizedHeader).toBe('date description debit credit');
    expect(parsed.metadata.locale).toBeUndefined();
  });

  it('splits a date heading over Date | Time beside a money heading over Debit | Credit', async () => {
    const rows = ROWS.map(([date, text, debit, credit]) => [date, '09:15', text, debit, credit]);
    const twoRows = await new ExcelParser().parse(
      workbook(
        'date-time.xlsx',
        [
          ['Booking date', '', 'Description', 'Amount (EUR)', ''],
          ['Date', 'Time', '', 'Debit', 'Credit'],
          ...rows,
        ],
        [
          { s: { r: 0, c: 0 }, e: { r: 0, c: 1 } },
          { s: { r: 0, c: 3 }, e: { r: 0, c: 4 } },
        ],
      ),
    );
    const oneRow = await new ExcelParser().parse(
      workbook('date-time-one-row.xlsx', [
        ['Date', 'Time', 'Description', 'Debit (EUR)', 'Credit (EUR)'],
        ...rows,
      ]),
    );

    expect(twoRows.transactions.filter(t => t.debit)).toHaveLength(3);
    expect(twoRows.transactions).toEqual(oneRow.transactions);
    expect(twoRows.dataLines).toBe(5);
  });

  it('leaves a one-row header as it was', async () => {
    const parsed = await new ExcelParser().parse(
      workbook('plain.xlsx', [['ACME Bank', '', 'Statement', ''], ...ONE_ROW_HEADER, ...ROWS]),
    );

    expect(money(parsed.transactions)).toHaveLength(5);
    expect(parsed.transactions.filter(t => t.credit)).toHaveLength(2);
    expect(parsed.dataLines).toBe(5);
  });

  /** Both formats of one sheet: what each parser makes of it. */
  const both = async (name: string, rows: unknown[][]) => [
    await new CsvParser().parse(csvFile(`${name}.csv`, rows)),
    await new ExcelParser().parse(workbook(`${name}.xlsx`, rows)),
  ];

  it.each([
    {
      name: 'wrapped-data',
      rows: [
        ['Date', 'Type', 'Description', 'Details', 'Amount'],
        ['02.03.2026', 'Card payment', 'Example Cafe', 'Lunch', -13.5],
        ['03.03.2026', 'Direct debit', 'ACME Telecom', '', -41],
        ['', '', 'Mobile data plan', 'Invoice March', ''],
        ['04.03.2026', 'Credit transfer', 'Member One', 'Rent share', 400],
      ],
      lines: 4,
      booked: [
        { day: 2, debit: 13.5, credit: null },
        { day: 3, debit: 41, credit: null },
        { day: 4, debit: null, credit: 400 },
      ],
    },
    {
      name: 'wrapped-mandate',
      rows: [
        ['Date', 'Type', 'Description', 'Reference', 'Amount'],
        ['03.03.2026', 'Direct debit', 'ACME Insurance', '', -41],
        ['', '', 'SEPA mandate ACME', 'Policy renewal', ''],
        ['04.03.2026', 'Card payment', 'Example Cafe', 'Lunch', -13.5],
      ],
      lines: 3,
      booked: [
        { day: 3, debit: 41, credit: null },
        { day: 4, debit: 13.5, credit: null },
      ],
    },
    {
      name: 'wrapped-deposit',
      rows: [
        ['Date', 'Type', 'Description', 'Note', 'Amount'],
        ['03.03.2026', 'Cash deposit', 'Branch ACME', '', 250],
        ['', '', 'Address update', 'Counter service', ''],
        ['04.03.2026', 'Card payment', 'Example Cafe', 'Lunch', -13.5],
      ],
      lines: 3,
      booked: [
        { day: 3, debit: null, credit: 250 },
        { day: 4, debit: 13.5, credit: null },
      ],
    },
  ])('books a transaction once when its description wraps onto a line of words ($name)', async ({
    name,
    rows,
    lines,
    booked,
  }) => {
    for (const parsed of await both(name, rows)) {
      expect(money(parsed.transactions)).toEqual(booked);
      expect(parsed.dataLines).toBe(lines);
    }
  });

  const SIGNED: unknown[][] = [
    ['02.03.2026', 'ACME Store purchase', -41],
    ['03.03.2026', 'Salary', 2100],
    ['04.03.2026', 'Example Cafe', -13.5],
  ];

  it.each([
    {
      name: 'textrow-trailing-blank',
      rows: [
        ['Date', 'Description', 'Amount', ''],
        ['', 'Card transactions', 'Direct debit account', 'Bank'],
        ...SIGNED.map(row => [...row, '']),
      ],
    },
    {
      name: 'textrow-keywords-blankcol',
      rows: [
        ['Date', 'Details', '', 'Amount'],
        ['', 'Bank account transfer details', 'Deposit', ''],
        ...SIGNED.map(([date, text, amount]) => [date, text, 'Card', amount]),
      ],
    },
  ])('reads a line of words under a one-row header as before ($name)', async ({ name, rows }) => {
    for (const parsed of await both(name, rows)) {
      // The signed Amount column still decides: the salary is money in.
      expect(money(parsed.transactions)).toEqual([
        { day: 2, debit: 41, credit: null },
        { day: 3, debit: null, credit: 2100 },
        { day: 4, debit: 13.5, credit: null },
      ]);
      expect(parsed.dataLines).toBe(4);
      expect(parsed.checks).toEqual([{ code: 'amount_sides', passed: true }]);
    }
  });

  it('keeps the Description column when Date | Time and the sides sit in the lower row', async () => {
    const rows = ROWS.map(([date, text, debit, credit]) => [date, '09:15', text, debit, credit]);
    const [csvTwo, xlsxTwo] = await both('date-sides-two', [
      ['Booking date', '', 'Description', 'Amount (EUR)', ''],
      ['Date', 'Time', '', 'Debit', 'Credit'],
      ...rows,
    ]);
    const [csvOne, xlsxOne] = await both('date-sides-one', [
      ['Date', 'Time', 'Description', 'Debit (EUR)', 'Credit (EUR)'],
      ...rows,
    ]);
    const named = (transactions: ParsedTransaction[]) =>
      transactions.map(t => [t.debit ?? null, t.credit ?? null, t.counterpartyName, t.paymentPurpose]);

    expect(named(csvTwo.transactions)).toEqual(named(csvOne.transactions));
    expect(csvTwo.transactions[0].counterpartyName).toBe('ACME Store purchase');
    expect(xlsxTwo.transactions).toEqual(xlsxOne.transactions);
  });

  it.each([
    ['Money out', 'Money in'],
    ['Debit amount', 'Credit amount'],
    ['Debe', 'Haber'],
    ['Дебет', 'Кредит'],
  ])('reads "%s | %s" under a merged heading as its one-row twin', async (out, into) => {
    const [csvTwo, xlsxTwo] = await both(`parts-${out}`, [
      ['Date', 'Description', 'Amount', ''],
      ['', '', out, into],
      ...ROWS,
    ]);
    const [csvOne, xlsxOne] = await both(`parts-one-${out}`, [['Date', 'Description', out, into], ...ROWS]);

    expect(money(csvTwo.transactions)).toEqual(money(csvOne.transactions));
    expect(money(xlsxTwo.transactions)).toEqual(money(xlsxOne.transactions));
    expect(xlsxTwo.transactions.filter(t => t.credit)).toHaveLength(2);
  });

  it.each([
    ['Сумма в валюте счета', ['Дата', 'Назначение'], ['Дебет', 'Кредит']],
    ['Amount in account currency', ['Date', 'Description'], ['Debit', 'Credit']],
  ])('takes the joined row as the header where "%s" alone scores the same', async (
    heading,
    leading,
    parts,
  ) => {
    const [csvTwo, xlsxTwo] = await both(`tie-${parts[0]}`, [
      [...leading, heading, ''],
      ['', '', ...parts],
      ...ROWS,
    ]);
    const [csvOne, xlsxOne] = await both(`tie-one-${parts[0]}`, [[...leading, ...parts], ...ROWS]);

    expect(money(csvTwo.transactions)).toEqual(money(csvOne.transactions));
    expect(xlsxTwo.transactions).toEqual(xlsxOne.transactions);
    expect(xlsxTwo.transactions.filter(t => t.credit)).toHaveLength(2);
    expect([csvTwo.dataLines, xlsxTwo.dataLines]).toEqual([5, 5]);
  });

  it('leaves Debit | Credit alone over dates written in words under Credit', async () => {
    const rows = [
      ...TWO_ROW_HEADER,
      ['02.03.2026', 'ACME Store purchase', 41, ''],
      ['03.03.2026', 'Salary', '', '03 Mar 2026'],
      ['04.03.2026', 'Example Cafe', 13.5, ''],
    ];
    for (const parsed of await both('words-under-credit', rows)) {
      // The sub-header still counts as a line, and no date is booked as money.
      expect(parsed.dataLines).toBe(4);
      expect(parsed.transactions.every(t => (t.credit ?? 0) < 100 && (t.debit ?? 0) < 100)).toBe(true);
    }
  });

  it('reads a month with only debits as its one-row twin', async () => {
    const debits = ROWS.filter(([, , debit]) => debit !== '');
    const [csvTwo, xlsxTwo] = await both('debits-only', [...TWO_ROW_HEADER, ...debits]);
    const [csvOne, xlsxOne] = await both('debits-only-one', [...ONE_ROW_HEADER, ...debits]);

    expect(money(xlsxTwo.transactions)).toEqual([
      { day: 2, debit: 41, credit: null },
      { day: 4, debit: 13.5, credit: null },
      { day: 6, debit: 810, credit: null },
    ]);
    expect(xlsxTwo.transactions).toEqual(xlsxOne.transactions);
    expect(money(csvTwo.transactions)).toEqual(money(csvOne.transactions));
    expect(xlsxTwo.checks).toBeUndefined();
  });

  const BOOKED_SIGNED = [
    { day: 2, debit: 41, credit: null },
    { day: 3, debit: null, credit: 2100 },
    { day: 4, debit: 13.5, credit: null },
  ];
  const SIDES_HELD = [{ code: 'amount_sides', passed: true }];
  const withBalance = SIGNED.map((row, at) => [...row, 1000 + at * 10]);

  /** Shapes the second review found: each reads exactly as on main, in CSV and XLSX. */
  it.each([
    {
      name: 'stray Deposit above an unnamed balance column',
      rows: [['Statement', '', '', 'Deposit'], ['Date', 'Description', 'Amount', ''], ...withBalance],
      booked: BOOKED_SIGNED,
      lines: { csv: 3, xlsx: 3 },
      checks: SIDES_HELD,
    },
    {
      name: 'stray Direct debit above an unnamed balance column',
      rows: [['ACME Bank', '', '', 'Direct debit'], ['Date', 'Description', 'Amount', ''], ...withBalance],
      booked: BOOKED_SIGNED,
      lines: { csv: 3, xlsx: 3 },
      checks: SIDES_HELD,
    },
    {
      name: 'stray Deposit above row numbers',
      rows: [
        ['Product', 'Savings', '', ''],
        ['Deposit', 'Savings', '', ''],
        ['', 'Date', 'Description', 'Amount'],
        ...SIGNED.map((row, at) => [at + 1, ...row]),
      ],
      booked: BOOKED_SIGNED,
      lines: { csv: 3, xlsx: 3 },
      checks: SIDES_HELD,
    },
    {
      name: 'stray Deposit above a header with no money column',
      rows: [
        ['Account', '', '', 'Deposit'],
        ['Date', 'Description', '', ''],
        ...SIGNED.map(([date, text, amount], at) => [date, text, amount, 1000 + at * 10]),
      ],
      booked: [],
      lines: { csv: 5, xlsx: 4 },
      checks: undefined,
    },
    {
      name: 'text line under the header, over a blank header cell',
      rows: [
        ['Date', 'Details', '', 'Amount'],
        ['', 'Bank transfer', 'Cash deposit', ''],
        ...SIGNED.map(([date, text, amount]) => [date, text, 'Card', amount]),
      ],
      booked: BOOKED_SIGNED,
      lines: { csv: 4, xlsx: 4 },
      checks: SIDES_HELD,
    },
    {
      name: 'Deposit | Bank under a signed Amount',
      rows: [
        ['Date', 'Description', 'Amount', ''],
        ['', '', 'Deposit', 'Bank'],
        ['02.03.2026', 'ACME Store purchase', -41, 'EUR'],
        ['03.03.2026', 'Salary', 2100, 'EUR'],
      ],
      booked: BOOKED_SIGNED.slice(0, 2),
      lines: { csv: 3, xlsx: 3 },
      checks: SIDES_HELD,
    },
    {
      name: 'Debit | Credit over signed amounts and a currency column',
      rows: [
        ['Date', 'Description', 'Amount', ''],
        ['', '', 'Debit', 'Credit'],
        ['02.03.2026', 'ACME Store purchase', -41, 'EUR'],
        ['03.03.2026', 'Salary', 2100, 'EUR'],
      ],
      booked: BOOKED_SIGNED.slice(0, 2),
      lines: { csv: 3, xlsx: 3 },
      checks: SIDES_HELD,
    },
    {
      name: 'Debit | Credit over a signed amount and a running balance',
      rows: [['Date', 'Description', 'Amount', ''], ['', '', 'Debit', 'Credit'], ...withBalance],
      booked: BOOKED_SIGNED,
      lines: { csv: 4, xlsx: 4 },
      checks: SIDES_HELD,
    },
    {
      name: 'an unknown money heading (Bedrag) and a text pair deep in the data',
      rows: [
        ['Datum', 'Omschrijving', 'Bedrag', ''],
        ['02.03.2026', 'ACME Store purchase', -41, ''],
        ['03.03.2026', 'Salary', 2100, ''],
        ['Updated', 'Note', '', ''],
        ['', 'Deposit', 'Bank', ''],
        ['04.03.2026', 'Example Cafe', -13.5, ''],
      ],
      booked: [2, 3, 4].map(day => ({ day, debit: null, credit: null })),
      lines: { csv: 6, xlsx: 5 },
      checks: undefined,
    },
    {
      name: 'unknown side headings (Débit | Crédit) and a text pair deep in the data',
      rows: [
        ['Date', 'Libellé', 'Débit', 'Crédit'],
        ['02.03.2026', 'ACME Store purchase', 41, ''],
        ['03.03.2026', 'Salary', '', 2100],
        ['Updated', 'Note', '', ''],
        ['', 'Deposit', 'Bank', ''],
        ['04.03.2026', 'Example Cafe', 13.5, ''],
      ],
      booked: [2, 3, 4].map(day => ({ day, debit: null, credit: null })),
      lines: { csv: 6, xlsx: 5 },
      checks: undefined,
    },
  ])('reads as before: $name', async ({ name, rows, booked, lines, checks }) => {
    const [csv, sheet] = await both(name.replace(/\W+/g, '-'), rows);
    for (const [parsed, format] of [
      [csv, 'csv'],
      [sheet, 'xlsx'],
    ] as const) {
      expect(money(parsed.transactions)).toEqual(booked);
      expect(parsed.dataLines).toBe(lines[format]);
      expect(parsed.checks).toEqual(checks);
      // No text moved into a bank or account column.
      expect(parsed.transactions.every(t => !t.counterpartyBank && !t.counterpartyAccount)).toBe(true);
    }
  });
});
