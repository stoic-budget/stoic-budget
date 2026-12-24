import { joinTwoRowHeader } from '@/modules/parsing/helpers/tabular-header-rows.helper';
import { CsvParser } from '@/modules/parsing/parsers/csv.parser';

const parser = new CsvParser();
const mapColumns = (headers: string[]) => parser['mapColumns'](headers);

/** The rows come back with the same content: nothing joined. */
const expectUnchanged = (rows: string[][]) => {
  const before = rows.map(row => [...row]);
  expect(joinTwoRowHeader(rows, mapColumns)).toEqual(before);
};

const ISSUE_PARENT = ['Booking date', 'Description', 'Amount (EUR)', ''];

describe('joinTwoRowHeader (#1772)', () => {
  it('reads a merged "Amount" over Debit | Credit as Debit and Credit, keeping the upper row', () => {
    const rows = [ISSUE_PARENT, ['', '', 'Debit', 'Credit'], ['02.03.2026', 'ACME Store', '41.00', '']];

    const joined = joinTwoRowHeader(rows, mapColumns);

    expect(joined[0]).toEqual(ISSUE_PARENT);
    expect(joined[1]).toEqual(['Booking date', 'Description', 'Debit', 'Credit']);
    expect(joined[2]).toEqual(rows[2]);
  });

  it('reads a merged parent over Date | Time as its own sub-labels', () => {
    const rows = [
      ['Transaction', '', 'Description', 'Amount'],
      ['Date', 'Time', '', ''],
      ['02.03.2026', '09:15', 'Example Cafe', '-13.50'],
    ];

    // "Transaction Time" would read as the purpose and take it from Description.
    expect(joinTwoRowHeader(rows, mapColumns)[1]).toEqual(['Date', 'Time', 'Description', 'Amount']);
  });

  it('keeps the upper row\'s heading when the lower row alone already finds the table', () => {
    const rows = [
      ['Transaction', '', 'Description', 'Amount (EUR)', ''],
      ['Date', 'Time', '', 'Debit', 'Credit'],
    ];

    expect(joinTwoRowHeader(rows, mapColumns)[1]).toEqual([
      'Date',
      'Time',
      'Description',
      'Debit',
      'Credit',
    ]);
  });

  it('leaves a pair alone when the sub-labels would lose what the parent named', () => {
    // "Datum" names the date column; "Buchung | Valuta" alone name nothing.
    expectUnchanged([
      ['Description', 'Datum', '', 'Amount'],
      ['', 'Buchung', 'Valuta', ''],
    ]);
  });

  it('leaves a pair alone when joining names no more columns than the upper row', () => {
    expectUnchanged([
      ['Date', 'Description', 'Amount', ''],
      ['', '', 'Betrag', 'Note'],
    ]);
  });

  it('leaves a lower row alone when the upper row adds no column to it', () => {
    // "Notes" fills the blank, but names nothing the lower row did not already.
    expectUnchanged([
      ['Transaction', '', 'Notes', 'Amount (EUR)', ''],
      ['Date', 'Time', '', 'Debit', 'Credit'],
    ]);
  });

  it('leaves a lower label alone under a heading of its own', () => {
    // Each label names one column, but "Card transactions" sits under Description, unmerged.
    expectUnchanged([
      ['Date', 'Description', 'Amount', ''],
      ['', 'Card transactions', 'Direct debit', 'Bank'],
    ]);
  });

  it('leaves a word under a blank top cell alone when nothing is merged', () => {
    expectUnchanged([
      ['', 'Description', 'Amount'],
      ['Date', '', ''],
    ]);
  });

  it('leaves a lower row with a figure in it alone', () => {
    expectUnchanged([ISSUE_PARENT, ['', '', 'Debit', 'Credit 2']]);
  });

  it('leaves an upper row with a figure in it alone', () => {
    expectUnchanged([
      ['Booking date', 'Description', 'Amount 2026', ''],
      ['', '', 'Debit', 'Credit'],
    ]);
  });

  it('leaves a single-row header and the text line under it alone', () => {
    expectUnchanged([
      ['Date', 'Description', 'Amount', ''],
      ['', 'Opening balance', '', ''],
      ['02.03.2026', 'ACME Store', '-41.00', ''],
    ]);
  });

  it('leaves a title above a full header alone', () => {
    expectUnchanged([
      ['ACME Bank', '', 'Statement', ''],
      ['Date', 'Description', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', '41.00', ''],
    ]);
  });

  it('leaves a wordy line under the header alone: it is data, not sub-labels', () => {
    // A lower label under a heading of its own, and one that names several columns.
    expectUnchanged([
      ['Date', 'Description', 'Amount', ''],
      ['', 'Card transactions', 'Direct debit account', 'Bank'],
    ]);
    expectUnchanged([
      ['Date', 'Details', '', 'Amount'],
      ['', 'Bank account transfer details', 'Deposit', ''],
    ]);
  });

  it('looks no further than the table\'s own header', () => {
    // A two-row shape under the header is a wrapped transaction line.
    expectUnchanged([
      ['Date', 'Description', 'Amount (EUR)', '', 'Type'],
      ['02.03.2026', 'ACME Store', '-41.00', '', 'Card'],
      ['Booking date', 'Description', 'Amount (EUR)', '', ''],
      ['', '', 'Debit', 'Credit', ''],
    ]);
  });
});
