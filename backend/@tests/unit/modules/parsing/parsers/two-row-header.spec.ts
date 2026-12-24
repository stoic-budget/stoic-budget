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
    // The upper row now sits above the header, so its "(EUR)" is seen.
    expect(twoRows.metadata.currency).toBe('EUR');
  });

  it('finds the date under a parent merged over Date | Time', async () => {
    const rows = [
      ['02.03.2026', '09:15', 'Example Cafe', -13.5],
      ['03.03.2026', '18:40', 'ACME Store', -41],
    ];
    const twoRows = await new ExcelParser().parse(
      workbook(
        'date-time.xlsx',
        [['Transaction', '', 'Description', 'Amount'], ['Date', 'Time', '', ''], ...rows],
        [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }],
      ),
    );
    const oneRow = await new ExcelParser().parse(
      workbook('date-time-one-row.xlsx', [['Date', 'Time', 'Description', 'Amount'], ...rows]),
    );

    expect(money(twoRows.transactions)).toEqual([
      { day: 2, debit: 13.5, credit: null },
      { day: 3, debit: 41, credit: null },
    ]);
    expect(twoRows.transactions).toEqual(oneRow.transactions);
    expect(twoRows.dataLines).toBe(2);
  });

  it('leaves a one-row header as it was', async () => {
    const parsed = await new ExcelParser().parse(
      workbook('plain.xlsx', [['ACME Bank', '', 'Statement', ''], ...ONE_ROW_HEADER, ...ROWS]),
    );

    expect(money(parsed.transactions)).toHaveLength(5);
    expect(parsed.transactions.filter(t => t.credit)).toHaveLength(2);
    expect(parsed.dataLines).toBe(5);
  });
});
