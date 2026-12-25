import { joinTwoRowHeader } from '@/modules/parsing/helpers/tabular-header-rows.helper';
import { CsvParser } from '@/modules/parsing/parsers/csv.parser';

const parser = new CsvParser();
const mapColumns = (headers: string[]) => parser['mapColumns'](headers);

/**
 * Two transaction rows whose figures alternate from column to column: any two
 * neighbouring columns read as a Debit | Credit pair with one side per row.
 */
const FIGURES = [
  ['02.03.2026', '1.00', '', '1.00', ''],
  ['03.03.2026', '', '2.00', '', '2.00'],
];
/** The header rows and transaction rows below them. */
const withData = (rows: string[][]) => [
  ...rows,
  ...FIGURES.map(row => row.slice(0, rows[0].length)),
];
const join = (rows: string[][]) => joinTwoRowHeader(rows, mapColumns);
/** The lower header row after the join. */
const joinedRow = (rows: string[][], at = rows.length - 1) => join(withData(rows)).rows[at];

/** The rows come back with the same content and no header: nothing joined. */
const expectSame = (rows: string[][]) => {
  const before = rows.map(row => [...row]);
  expect(join(rows)).toEqual({ rows: before, headerIndex: null });
};
/** Nothing joined, though the sides hold money. */
const expectUnchanged = (rows: string[][]) => expectSame(withData(rows));

const ISSUE_PARENT = ['Booking date', 'Description', 'Amount (EUR)', ''];

describe('joinTwoRowHeader (#1772)', () => {
  it('splits a merged "Amount" into Debit and Credit, keeping the upper row', () => {
    const rows = [
      ISSUE_PARENT,
      ['', '', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', '41.00', ''],
      ['03.03.2026', 'Salary', '', '2,100.00'],
    ];

    const joined = join(rows);

    expect(joined.rows[0]).toEqual(ISSUE_PARENT);
    expect(joined.rows[1]).toEqual(['Booking date', 'Description', 'Debit', 'Credit']);
    expect(joined.rows.slice(2)).toEqual(rows.slice(2));
    // The joined row is the header.
    expect(joined.headerIndex).toBe(1);
  });

  it.each([
    [['Money out', 'Money in']],
    [['Debit amount', 'Credit amount']],
    [['Withdrawals', 'Deposits']],
    [['Credit (EUR)', 'Debit (EUR)']],
    [['Debe', 'Haber']],
    [['Дебет', 'Кредит']],
  ])('splits a merged money heading into %j', parts => {
    expect(joinedRow([ISSUE_PARENT, ['', '', ...parts]])).toEqual([
      'Booking date',
      'Description',
      ...parts,
    ]);
  });

  it('splits a merged date heading into Date and Time', () => {
    const rows = [
      ['Booking date', '', 'Description', 'Amount'],
      ['Date', 'Time', '', ''],
    ];

    expect(joinedRow(rows)).toEqual(['Date', 'Time', 'Description', 'Amount']);
  });

  it('reads a title row above a genuine two-row header', () => {
    const rows = [['ACME Bank', '', '', ''], ISSUE_PARENT, ['', '', 'Debit', 'Credit']];

    expect(joinedRow(rows)).toEqual([
      'Booking date',
      'Description',
      'Debit',
      'Credit',
    ]);
  });

  it.each([
    ['text, not parts', ['', '', 'Direct debit', 'Cash deposit']],
    ['one side twice', ['', '', 'Debit', 'Withdrawal']],
    ['a part and a word', ['', '', 'Deposit', 'Bank']],
    ['words the guesser does not know', ['', '', 'Out', 'In']],
  ])('leaves a money heading alone over %s', (_case, lower) => {
    expectUnchanged([ISSUE_PARENT, lower]);
  });

  it('leaves a money heading alone over more cells than its two parts', () => {
    expectSame([
      ['Date', 'Amount', '', ''],
      ['', 'Debit', 'Credit', 'Fee'],
      ['02.03.2026', '41.00', '', ''],
      ['03.03.2026', '', '2100.00', ''],
    ]);
  });

  it('leaves a date heading alone over words that are no date or time', () => {
    // "Datum" over "Buchung | Valuta": the parts are no date words.
    expectUnchanged([
      ['Datum', '', 'Description', 'Amount'],
      ['Buchung', 'Valuta', '', ''],
    ]);
    // The same where another column still names the date.
    expectUnchanged([
      ['Date', 'Value date', '', 'Amount'],
      ['', 'Booking', 'Value', ''],
    ]);
  });

  it('leaves the whole pair alone when one spanning heading is not split into its parts', () => {
    // "Currency" is no date part, though Debit | Credit would split "Amount (EUR)".
    expectUnchanged([
      ['Booking date', '', 'Description', 'Amount (EUR)', ''],
      ['Date', 'Currency', '', 'Debit', 'Credit'],
    ]);
    // The same with nothing under "Booking date" itself.
    expectUnchanged([
      ['Booking date', '', 'Description', 'Amount (EUR)', ''],
      ['', 'Currency', '', 'Debit', 'Credit'],
    ]);
  });

  it('leaves a split alone that still finds no table', () => {
    expectUnchanged([
      ['Description', 'Amount (EUR)', ''],
      ['', 'Debit', 'Credit'],
    ]);
  });

  it('leaves a heading that is neither money nor a date alone', () => {
    expectUnchanged([
      ['Transaction', '', 'Description', 'Amount'],
      ['Date', 'Time', '', ''],
    ]);
  });

  it('leaves a stray word above a header alone, over the header\'s blank cell', () => {
    expectUnchanged([
      ['Statement', '', '', 'Deposit'],
      ['Date', 'Description', 'Amount', ''],
    ]);
    expectUnchanged([
      ['Deposit', 'Savings', '', ''],
      ['', 'Date', 'Description', 'Amount'],
    ]);
    // Only the stray word above the header: no heading is split, so nothing is joined.
    expectUnchanged([
      ['', '', '', 'Deposit'],
      ['Date', 'Description', 'Amount', ''],
    ]);
  });

  it('leaves a lower cell alone that is no heading of its own', () => {
    expectUnchanged([
      ['Date', 'Description', 'Amount', ''],
      ['', 'Groceries', 'Debit', 'Credit'],
    ]);
    // The same word under a blank upper cell, away from the split.
    expectSame([
      ['Date', 'Amount', '', 'Description', ''],
      ['', 'Debit', 'Credit', '', 'Groceries'],
      ['02.03.2026', '41.00', '', 'ACME Store', ''],
      ['03.03.2026', '', '2100.00', 'Salary', ''],
    ]);
  });

  it.each([['IBAN'], ['Account'], ['Beneficiary bank'], ['Tax ID']])(
    'lends "%s" down to a blank lower cell like any heading',
    title => {
      expect(
        joinedRow([
          ['Booking date', title, 'Amount (EUR)', ''],
          ['', '', 'Debit', 'Credit'],
        ]),
      ).toEqual(['Booking date', title, 'Debit', 'Credit']);
    },
  );

  it('leaves a lower word alone that renames a filled upper heading', () => {
    // "Balance" over "Credits" beside a genuine split (fz2-458).
    expectUnchanged([
      ['Дата', 'Balance', 'Transaction amount', '', 'Details'],
      ['', 'Credits', 'Дебет', 'Deposits', ''],
    ]);
    // "Withdrawals" under "Tax", "Direct debit" under "Statement" (fz1-55).
    expectUnchanged([
      ['Дата', 'Tax', 'Betrag', 'Statement', 'Importe', ''],
      ['', 'Withdrawals', '', 'Direct debit', 'Debit', 'Кредит'],
    ]);
    // "Payee" under "Description".
    expectUnchanged([
      ['Date', 'Description', 'Amount', ''],
      ['', 'Payee', 'Debit', 'Credit'],
    ]);
  });

  it.each([
    ['a period', ['Period', '01.03.2026 - 31.03.2026', '', '']],
    ['an account number', ['Account number', '12345678', '', '']],
    ['an opening balance', ['Opening balance', '1000.00', '', '']],
    ['a dated opening balance', ['Opening balance', '01.03.2026', '1000.00', '']],
    ['a statement date beside a balance', ['Statement date', '31.03.2026', 'Balance', '3000']],
  ])('reads past %s above the header, which is no transaction row', (_case, preamble) => {
    expect(joinedRow([preamble, ISSUE_PARENT, ['', '', 'Debit', 'Credit']])).toEqual([
      'Booking date',
      'Description',
      'Debit',
      'Credit',
    ]);
  });

  it('stops at the first transaction row', () => {
    // An unknown money heading ("Kwota") finds no table; the scan still stops at the data.
    expectUnchanged([
      ['Data operacji', 'Opis', 'Kwota', ''],
      ['02.03.2026', 'ACME Store', '-41.00', ''],
      ISSUE_PARENT,
      ['', '', 'Debit', 'Credit'],
    ]);
  });

  it('stops at a transaction row whose date has a month name', () => {
    expectSame([
      ['Datum', 'Omschrijving', 'Bedrag', ''],
      ['02 Mar 2026', 'ACME Store purchase', '-41.00', ''],
      ['03 Mar 2026', 'Salary', '2100.00', ''],
      ['Updated', 'Note', '', ''],
      ['', 'Deposit', 'Bank', ''],
      ['04 Mar 2026', 'Example Cafe', '-13.50', ''],
    ]);
  });

  it('stops after the table\'s own header', () => {
    expectUnchanged([
      ['Date', 'Description', 'Amount (EUR)', ''],
      ['', 'Opening balance', '', ''],
      ISSUE_PARENT,
      ['', '', 'Debit', 'Credit'],
    ]);
  });

  const SPLIT = [ISSUE_PARENT, ['', '', 'Debit', 'Credit']];
  const rowsOf = (sides: [string, string][]) =>
    sides.map(([debit, credit], at) => [`0${(at % 9) + 1}.03.2026`, 'ACME Store', debit, credit]);

  it.each([
    // The header says Debit | Credit, but signed amounts sit under Debit and "EUR" under Credit.
    ['a word under Credit', [['-41.00', 'EUR'], ['2100.00', 'EUR']]],
    // A running balance under Credit: every row has a figure on both sides.
    ['a balance under Credit', [['-41.00', '959.00'], ['2100.00', '3059.00'], ['-13.50', '3045.50']]],
    // A date under Credit on rows of its own: "01.03.2026" is no figure.
    ['dates under Credit', [['41.00', ''], ['', '01.03.2026'], ['13.50', ''], ['', '02.03.2026']]],
    ['a date and time under Credit', [['41.00', ''], ['', '2026-03-02 10:15']]],
    ['dates in words under Credit', [['41.00', ''], ['', '01 Mar 2026'], ['13.50', ''], ['', '02 Mar 2026']]],
    ['month-first dates under Credit', [['41.00', ''], ['', 'Mar 1, 2026'], ['13.50', '']]],
    ['short-year dates under Credit', [['41.00', ''], ['', '01-Mar-26'], ['13.50', '']]],
    // Two rows of five with both sides: more than a quarter.
    ['both sides in two rows of five', [['41.00', ''], ['', '16.00'], ['13.50', '2.00'], ['', '2100.00'], ['810.00', '5.00']]],
    // A word under Debit far below the first rows: every row is read.
    ['a word under Debit in row 60', [...Array(59).fill(['41.00', '']), ['EUR', '']]],
    ['no figure in either column', [['', ''], ['', '']]],
    // Both signs under Debit, nothing under Credit: a signed amount under one word.
    ['a signed amount under Debit alone', [['-41.00', ''], ['2100.00', ''], ['-13.50', '']]],
    // A side holds one sign: below zero beside above zero is a signed amount.
    ['a negative debit beside credits', [['41.00', ''], ['', '2100.00'], ['-41.00', '']]],
    // A balance that is mostly zero under Credit, signed amounts under Debit.
    ['a balance mostly zero under Credit', [['41.00', '0'], ['-41.00', '0'], ['13.50', '0'], ['10.00', '23.50']]],
  ])('leaves Debit | Credit alone over %s', (_case, sides) => {
    expectSame([...SPLIT, ...rowsOf(sides as [string, string][])]);
  });

  it.each([
    ['debits only', [['41.00', ''], ['13.50', '']]],
    ['a credit only in row 56', [...Array(55).fill(['41.00', '']), ['', '2100.00']]],
    // One row of five with both sides, a total: no more than a quarter.
    ['both sides in one row of five', [['41.00', ''], ['', '16.00'], ['13.50', ''], ['', '2100.00'], ['54.50', '2116.00']]],
    // A zero on the other side is no figure there.
    ['zeros on the other side', [['41.00', '0.00'], ['0.00', '2100.00'], ['13.50', '0']]],
    ['dashes on the other side', [['41.00', '-'], ['–', '2100.00'], ['13.50', '—']]],
    ['debits printed below zero', [['-41.00', ''], ['-13.50', '']]],
  ])('splits Debit | Credit over %s', (_case, sides) => {
    expect(join([...SPLIT, ...rowsOf(sides as [string, string][])]).rows[1]).toEqual([
      'Booking date',
      'Description',
      'Debit',
      'Credit',
    ]);
  });

  it.each([
    ['a header repeated on a later page', [ISSUE_PARENT, ['', '', 'Debit', 'Credit']]],
    ['a turnover footer', [['', '', 'Turnover', 'Turnover'], ['', '', '54.50', '2100.00']]],
    ['a closing balance footer', [['Closing balance', '', 'EUR', '']]],
    ['a dated totals row', [['Total', '31.03.2026', '54.50', '2100.00']]],
  ])('reads only the dated rows of the data, past %s', (_case, extra) => {
    const rows = [
      ...SPLIT,
      ...rowsOf([['41.00', ''], ['', '2100.00']]),
      ...extra,
      ...rowsOf([['13.50', '']]),
    ];

    expect(join(rows).rows[1]).toEqual(['Booking date', 'Description', 'Debit', 'Credit']);
  });

  it('passes over a dated totals row with both sides among three rows', () => {
    const rows = [
      ...SPLIT,
      ...rowsOf([['41.00', ''], ['', '2100.00']]),
      ['Total', '31.03.2026', '41.00', '2100.00'],
    ];

    expect(join(rows).rows[1]).toEqual(['Booking date', 'Description', 'Debit', 'Credit']);
  });

  it.each([
    ['02 Mar 2026', '03 Mar 2026'],
    ['Mar 2, 2026', 'Mar 3, 2026'],
    ['02-Mar-26', '03-Mar-26'],
    ['2 марта 2026', '3 марта 2026'],
  ])('reads dates written with a month name ("%s")', (first, second) => {
    const rows = [
      ...SPLIT,
      [first, 'ACME Store', '41.00', ''],
      [second, 'Salary', '', '2100.00'],
    ];

    expect(join(rows).rows[1]).toEqual(['Booking date', 'Description', 'Debit', 'Credit']);
  });

  it('reads no date in words that name no month', () => {
    // "Unit 5, 2026" and "Order 12 2026" have a date's shape but no month: no row is dated.
    expectSame([
      ...SPLIT,
      ['Unit 5, 2026', 'ACME Store', '41.00', ''],
      ['Order 12 2026', 'Salary', '', '2100.00'],
    ]);
  });

  it('splits two money headings when one pair is empty in every row', () => {
    const rows = [
      ['Date', 'Description', 'Amount (EUR)', '', 'Amount (USD)', ''],
      ['', '', 'Debit', 'Credit', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', '41.00', '', '', ''],
      ['03.03.2026', 'Salary', '', '2100.00', '', ''],
    ];

    expect(join(rows).rows[1]).toEqual(['Date', 'Description', 'Debit', 'Credit', 'Debit', 'Credit']);
  });
});
