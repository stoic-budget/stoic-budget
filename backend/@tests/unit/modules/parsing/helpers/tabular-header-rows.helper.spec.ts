import { joinTwoRowHeader } from '@/modules/parsing/helpers/tabular-header-rows.helper';
import { CsvParser } from '@/modules/parsing/parsers/csv.parser';

const parser = new CsvParser();
const mapColumns = (headers: string[]) => parser['mapColumns'](headers);

/** A transaction row with a figure in every column but the date: any joined side column holds money. */
const FIGURES = ['02.03.2026', '1.00', '2.00', '3.00', '4.00'];
/** The header rows and a transaction row below them. */
const withData = (rows: string[][]) => [...rows, FIGURES.slice(0, rows[0].length)];
/** The lower header row after the join. */
const joinedRow = (rows: string[][], at = rows.length - 1) =>
  joinTwoRowHeader(withData(rows), mapColumns)[at];

/** The rows come back with the same content: nothing joined, though the sides hold money. */
const expectUnchanged = (rows: string[][]) => {
  const before = withData(rows).map(row => [...row]);
  expect(joinTwoRowHeader(withData(rows), mapColumns)).toEqual(before);
};

const ISSUE_PARENT = ['Booking date', 'Description', 'Amount (EUR)', ''];

describe('joinTwoRowHeader (#1772)', () => {
  it('splits a merged "Amount" into Debit and Credit, keeping the upper row', () => {
    const rows = [
      ISSUE_PARENT,
      ['', '', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', '41.00', ''],
      ['03.03.2026', 'Salary', '', '2,100.00'],
    ];

    const joined = joinTwoRowHeader(rows, mapColumns);

    expect(joined[0]).toEqual(ISSUE_PARENT);
    expect(joined[1]).toEqual(['Booking date', 'Description', 'Debit', 'Credit']);
    expect(joined.slice(2)).toEqual(rows.slice(2));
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
    expectUnchanged([
      ['Date', 'Amount', '', ''],
      ['', 'Debit', 'Credit', 'Fee'],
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
  });

  it('leaves a lower cell alone that is no heading of its own', () => {
    expectUnchanged([
      ['Date', 'Description', 'Amount', ''],
      ['', 'Groceries', 'Debit', 'Credit'],
    ]);
  });

  it('lends no title word to a blank lower cell', () => {
    // "Account" over a blank cell is a title, not a heading merged down.
    expectUnchanged([
      ['Account', 'Date', 'Amount', ''],
      ['', '', 'Debit', 'Credit'],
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

  it('stops after the table\'s own header', () => {
    expectUnchanged([
      ['Date', 'Description', 'Amount (EUR)', ''],
      ['', 'Opening balance', '', ''],
      ISSUE_PARENT,
      ['', '', 'Debit', 'Credit'],
    ]);
  });

  it('leaves Debit | Credit alone over a column that holds no figure', () => {
    // The header says Debit | Credit, but signed amounts sit under Debit and "EUR" under Credit.
    const rows = [
      ['Date', 'Description', 'Amount', ''],
      ['', '', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', '-41.00', 'EUR'],
      ['03.03.2026', 'Salary', '2100.00', 'EUR'],
    ];

    expect(joinTwoRowHeader(rows, mapColumns)).toEqual(rows.map(row => [...row]));
  });

  it('leaves Debit | Credit alone when the Credit column is empty in every row', () => {
    const rows = [
      ISSUE_PARENT,
      ['', '', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', '41.00', ''],
      ['04.03.2026', 'Example Cafe', '13.50', ''],
    ];

    expect(joinTwoRowHeader(rows, mapColumns)).toEqual(rows.map(row => [...row]));
  });
});
