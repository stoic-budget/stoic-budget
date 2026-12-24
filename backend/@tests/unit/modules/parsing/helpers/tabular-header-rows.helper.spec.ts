import { joinTwoRowHeader } from '@/modules/parsing/helpers/tabular-header-rows.helper';
import { CsvParser } from '@/modules/parsing/parsers/csv.parser';

const parser = new CsvParser();
const mapColumns = (headers: string[]) => parser['mapColumns'](headers);

describe('joinTwoRowHeader (#1772)', () => {
  it('reads a merged "Amount" over Debit | Credit as Debit and Credit, keeping the upper row', () => {
    const parent = ['Booking date', 'Description', 'Amount (EUR)', ''];
    const rows = [
      parent,
      ['', '', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', '41.00', ''],
    ];

    const joined = joinTwoRowHeader(rows, mapColumns);

    expect(joined[0]).toEqual(parent);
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

  it('leaves a pair alone when the sub-labels would lose what the parent named', () => {
    // "Datum" names the date column; "Buchung | Valuta" alone name nothing.
    const rows = [
      ['Description', 'Datum', '', 'Amount'],
      ['', 'Buchung', 'Valuta', ''],
      ['ACME Store', '02.03.2026', '03.03.2026', '-41.00'],
    ];

    expect(joinTwoRowHeader(rows, mapColumns)).toBe(rows);
  });

  it('leaves a single-row header and its data alone', () => {
    const rows = [
      ['Date', 'Description', 'Amount', ''],
      ['', 'Opening balance', '', ''],
      ['02.03.2026', 'ACME Store', '-41.00', ''],
    ];

    expect(joinTwoRowHeader(rows, mapColumns)).toBe(rows);
  });

  it('leaves a title above a full header alone', () => {
    const rows = [
      ['ACME Bank', '', 'Statement', ''],
      ['Date', 'Description', 'Debit', 'Credit'],
      ['02.03.2026', 'ACME Store', '41.00', ''],
    ];

    expect(joinTwoRowHeader(rows, mapColumns)).toBe(rows);
  });
});
