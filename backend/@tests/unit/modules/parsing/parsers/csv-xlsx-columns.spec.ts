import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import AdmZip from 'adm-zip';
import * as xlsx from 'xlsx';
import type { ParsedTransaction } from '@/modules/parsing/interfaces/parsed-statement.interface';
import { CsvParser } from '@/modules/parsing/parsers/csv.parser';
import { DocxParser } from '@/modules/parsing/parsers/docx.parser';
import { ExcelParser } from '@/modules/parsing/parsers/excel.parser';

// The same table saved as CSV and as XLSX reads the same (#1775).
describe('one table read the same as CSV, XLSX and DOCX (#1775)', () => {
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
  const xlsxOf = (name: string, table: unknown[][]) => {
    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(workbook, xlsx.utils.aoa_to_sheet(table), 'Statement');
    const filePath = path.join(dir, name);
    xlsx.writeFile(workbook, filePath);
    return new ExcelParser().parse(filePath);
  };

  it('takes the Description over a Details column of direction words in an XLSX (#1575)', async () => {
    const payee = 'ACME Store';
    const parsed = await xlsxOf('details-first.xlsx', [
      ['Details', 'Date', 'Description', 'Amount'],
      ['DEBIT', '2026-03-02', payee, -12.5],
    ]);

    expect(parsed.transactions[0]).toEqual(
      expect.objectContaining({ counterpartyName: payee, paymentPurpose: '', debit: 12.5 }),
    );
  });

  it.each(['Purpose', 'Назначение платежа'])('keeps an XLSX %s column the purpose', async header => {
    const purpose = 'Invoice 12 for Example Cafe';
    const parsed = await xlsxOf(`purpose-${header.length}.xlsx`, [
      ['Date', header, 'Amount'],
      ['2026-03-02', purpose, -12.5],
    ]);

    expect(parsed.transactions[0].paymentPurpose).toBe(purpose);
    expect(parsed.transactions[0].counterpartyName).not.toBe(purpose);
  });

  it('takes the payee from the description in a DOCX table too, as printed', async () => {
    // "Taxi 12" has the shape of a day without a year ("Apr 8"), but is no date.
    const table = [...rows, { date: '2026-03-12', description: 'Taxi 12', amount: -9 }];
    const cell = (text: string) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
    const tableRows = [header, ...table.map(row => [row.date, row.description, row.amount.toFixed(2)])];
    const zip = new AdmZip();
    zip.addFile(
      'word/document.xml',
      Buffer.from(
        `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:tbl>${tableRows
          .map(cells => `<w:tr>${cells.map(cell).join('')}</w:tr>`)
          .join('')}</w:tbl></w:body></w:document>`,
      ),
    );
    const docxPath = path.join(dir, 'statement.docx');
    zip.writeZip(docxPath);

    const parsed = await new DocxParser().parse(docxPath);

    expect(parsed.transactions.map(t => t.counterpartyName)).toEqual(table.map(row => row.description));
  });
});
