import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as xlsx from 'xlsx';
import type { ParsedTransaction } from '@/modules/parsing/interfaces/parsed-statement.interface';
import { CsvParser } from '@/modules/parsing/parsers/csv.parser';
import { ExcelParser } from '@/modules/parsing/parsers/excel.parser';

// The same table saved as CSV and as XLSX reads the same (#1775).
describe('a "Date | Description | Amount" table as CSV and as XLSX', () => {
  const header = ['Date', 'Description', 'Amount'];
  const rows = [
    { date: '2026-03-02', serial: 46083, description: 'ACME Store purchase', amount: -40 },
    { date: '2026-03-05', serial: 46086, description: 'Example Cafe', amount: -12.5 },
    { date: '2026-03-10', serial: 46091, description: 'Salary Example Employer', amount: 2000 },
  ];
  let dir: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-xlsx-columns-'));
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const read = (transactions: ParsedTransaction[]) =>
    transactions.map(t => ({
      payee: t.counterpartyName,
      purpose: t.paymentPurpose,
      day: [t.transactionDate.getFullYear(), t.transactionDate.getMonth() + 1, t.transactionDate.getDate()],
      debit: t.debit ?? null,
      credit: t.credit ?? null,
      currency: t.currency,
    }));

  it('takes the payee from the description in both, with the same days and amounts', async () => {
    const csvPath = path.join(dir, 'statement.csv');
    const csvLines = rows.map(row => [row.date, row.description, row.amount.toFixed(2)].join(','));
    fs.writeFileSync(csvPath, [header.join(','), ...csvLines].join('\n'), 'utf-8');
    // As a bank's XLSX holds them: dates as day serials in a date format, amounts as numbers.
    const sheet = xlsx.utils.aoa_to_sheet([header, ...rows.map(row => [row.serial, row.description, row.amount])]);
    for (const index of rows.keys()) {
      sheet[xlsx.utils.encode_cell({ r: index + 1, c: 0 })].z = 'yyyy-mm-dd';
    }
    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(workbook, sheet, 'Statement');
    const xlsxPath = path.join(dir, 'statement.xlsx');
    xlsx.writeFile(workbook, xlsxPath);

    const fromCsv = read((await new CsvParser().parse(csvPath)).transactions);
    const fromXlsx = read((await new ExcelParser().parse(xlsxPath)).transactions);

    expect(fromCsv.map(({ payee, day, debit, credit }) => ({ payee, day, debit, credit }))).toEqual([
      { payee: rows[0].description, day: [2026, 3, 2], debit: 40, credit: null },
      { payee: rows[1].description, day: [2026, 3, 5], debit: 12.5, credit: null },
      { payee: rows[2].description, day: [2026, 3, 10], debit: null, credit: 2000 },
    ]);
    expect(fromXlsx).toEqual(fromCsv);
  });
});
