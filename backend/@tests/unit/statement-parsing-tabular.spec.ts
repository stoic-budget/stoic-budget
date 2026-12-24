import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import AdmZip from 'adm-zip';
import { normalizeDate, normalizeNumber } from '../../src/common/utils/number-normalizer.util';
import { BankName, FileType } from '../../src/entities/statement.entity';
import { DocxParser } from '../../src/modules/parsing/parsers/docx.parser';
import { ExcelParser } from '../../src/modules/parsing/parsers/excel.parser';

describe('normalizeNumber', () => {
  it('treats commas as thousands separators', () => {
    expect(normalizeNumber('2,000')).toBe(2000);
    expect(normalizeNumber('1,000,000')).toBe(1000000);
    expect(normalizeNumber('$15,050.80')).toBe(15050.8);
    expect(normalizeNumber('£1,265.34')).toBe(1265.34);
  });

  it('keeps comma as decimal separator when not a thousands pattern', () => {
    expect(normalizeNumber('123,45')).toBe(123.45);
    expect(normalizeNumber('1 234,56')).toBe(1234.56);
  });

  it('handles negatives and plain numbers', () => {
    expect(normalizeNumber('-356.04')).toBe(-356.04);
    expect(normalizeNumber(42)).toBe(42);
  });
});

describe('normalizeDate', () => {
  it('rejects garbage years from stray numeric strings', () => {
    expect(normalizeDate('45424')).toBeNull();
    expect(normalizeDate('499')).toBeNull();
  });

  it('swaps month/day for US-style MM/DD/YYYY', () => {
    const date = normalizeDate('09/15/2016');
    expect(date?.getFullYear()).toBe(2016);
    expect(date?.getMonth()).toBe(8);
    expect(date?.getDate()).toBe(15);
    const swapped = normalizeDate('15/09/2016');
    expect(swapped?.getMonth()).toBe(8);
    expect(swapped?.getDate()).toBe(15);
  });

  it('never returns an Invalid Date', () => {
    for (const input of ['13/13/2020', '00/00/0000', 'garbage']) {
      const result = normalizeDate(input);
      if (result) {
        expect(Number.isNaN(result.getTime())).toBe(false);
      }
    }
  });
});

describe('ExcelParser header scan', () => {
  it('finds the transaction header below title rows and converts serial dates', async () => {
    // Build a workbook shaped like real statement templates: title rows,
    // then a header row, then rows with Excel serial dates.
    const xlsx = await import('xlsx');
    const rows = [
      ['My Company', '', '', ''],
      ['STATEMENT OF ACCOUNT', '', '', ''],
      ['', '', '', ''],
      ['DATE', 'DESCRIPTION', 'CHARGES', 'CREDITS'],
      [45424, 'The Phone Company', 500, ''],
      [45425, 'Woodgrove Bank', '', 250],
      // A blank row at the end is no data line.
      ['', '', '', ''],
    ];
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet(rows), 'Statement');
    const filePath = path.join(os.tmpdir(), `parser-test-${process.pid}.xlsx`);
    xlsx.writeFile(wb, filePath);

    try {
      const parsed = await new ExcelParser().parse(filePath);
      expect(parsed.transactions).toHaveLength(2);
      expect(parsed.transactions[0].debit).toBe(500);
      // A lone Description names who was paid, as in a CSV with the same header (#1775).
      expect(parsed.transactions[0].counterpartyName).toBe('The Phone Company');
      expect(parsed.transactions[0].transactionDate.getUTCFullYear()).toBe(2024);
      expect(parsed.transactions[1].credit).toBe(250);
      // Neither the title rows above the header nor the blank row are data lines (#1381).
      expect(parsed.dataLines).toBe(2);
    } finally {
      fs.unlinkSync(filePath);
    }
  });

  it('reads the currency only from above the table, never from a word in a row (#675)', async () => {
    const xlsx = await import('xlsx');
    const workbook = (rows: unknown[][]) => {
      const wb = xlsx.utils.book_new();
      xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet(rows), 'Statement');
      const filePath = path.join(os.tmpdir(), `parser-currency-${process.pid}-${rows.length}.xlsx`);
      xlsx.writeFile(wb, filePath);
      return filePath;
    };
    const table = [
      ['DATE', 'DESCRIPTION', 'CHARGES', 'CREDITS'],
      [45424, 'TRY FITNESS CLUB', 30, ''],
      [45425, 'ACME Store refund of 12 USD', '', 12],
    ];
    const unstated = workbook([['ACME Bank'], ['in eur'], ...table]);
    const stated = workbook([['ACME Bank'], ['Currency: EUR'], ['', ''], ...table]);
    const inHeader = workbook([['DATE', 'DESCRIPTION', 'CHARGES (GBP)', 'CREDITS'], ...table.slice(1)]);

    try {
      // None stated (a lower-case "eur" is a word): left to the wallet, then the workspace — not lira, not USD.
      expect((await new ExcelParser().parse(unstated)).metadata.currency).toBe('');
      expect((await new ExcelParser().parse(stated)).metadata.currency).toBe('EUR');
      // A column title states it too.
      expect((await new ExcelParser().parse(inHeader)).metadata.currency).toBe('GBP');
    } finally {
      for (const file of [unstated, stated, inHeader]) fs.unlinkSync(file);
    }
  });
});

describe('ExcelParser with nothing on the first sheet', () => {
  const parseSheets = async (later: unknown[][] | { '!ref': string }) => {
    const xlsx = await import('xlsx');
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet([['Cover']]), 'Cover');
    const sheet = Array.isArray(later) ? xlsx.utils.aoa_to_sheet(later) : { ...later };
    xlsx.utils.book_append_sheet(wb, sheet as never, 'Data');
    const filePath = path.join(os.tmpdir(), `parser-sheets-${process.pid}-${Math.random()}.xlsx`);
    xlsx.writeFile(wb, filePath);
    try {
      return await new ExcelParser().parse(filePath).then(
        () => 'parsed',
        (error: Error) => error.message,
      );
    } finally {
      fs.unlinkSync(filePath);
    }
  };

  it('says the rows are on a later sheet', async () => {
    const rows = [
      ['Day', 'Shop', 'Spent'],
      ['2026-06-03', 'Beta Florist', -13],
    ];
    expect(await parseSheets(rows)).toBe('Excel file has no data rows on its first sheet');
  });

  it('calls a later sheet with only blank cells empty', async () => {
    const blank = Array.from({ length: 5 }, () => ['', '', '']);
    expect(await parseSheets(blank)).toBe('Excel file is empty or has no data rows');
    expect(await parseSheets({ '!ref': 'A1:C20' })).toBe('Excel file is empty or has no data rows');
  });
});

describe('ExcelParser and the decimal mark question (#1139)', () => {
  const book = async (name: string, rows: unknown[][]) => {
    const xlsx = await import('xlsx');
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet(rows), 'Statement');
    const filePath = path.join(os.tmpdir(), `parser-test-${process.pid}-${name}.xlsx`);
    xlsx.writeFile(wb, filePath);
    return filePath;
  };
  const asked = (checks?: { code: string }[]) => (checks ?? []).filter(c => c.code === 'decimal_mark');

  it('asks nothing of numeric cells, and asks about text figures as the CSV does', async () => {
    const numeric = await book('kwd-numeric', [
      ['DATE', 'DESCRIPTION', 'AMOUNT'],
      ['02/03/2026', 'ACME Store', -12.345],
      ['03/03/2026', 'ACME Store', 1500],
    ]);
    const text = await book('kwd-text', [
      ['DATE', 'DESCRIPTION', 'AMOUNT'],
      ['02/03/2026', 'ACME Store', '-12,345'],
      ['03/03/2026', 'ACME Store', '1,500'],
    ]);
    try {
      const read = await new ExcelParser().parse(numeric, undefined, undefined, 'KWD');
      expect(asked(read.checks)).toEqual([]);
      expect(read.transactions.map(t => t.debit ?? t.credit)).toEqual([12.345, 1500]);
      const asking = await new ExcelParser().parse(text, undefined, undefined, 'KWD');
      expect(asked(asking.checks)).toHaveLength(1);
    } finally {
      fs.rmSync(numeric, { force: true });
      fs.rmSync(text, { force: true });
    }
  });
});

describe('ExcelParser text dates (#674)', () => {
  const sheet = async (name: string, rows: unknown[][]) => {
    const xlsx = await import('xlsx');
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet(rows), 'Statement');
    const filePath = path.join(os.tmpdir(), `parser-test-${process.pid}-${name}.xlsx`);
    xlsx.writeFile(wb, filePath);
    return filePath;
  };
  const day = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()];

  it('reads every text date of the file in one month-first order', async () => {
    const filePath = await sheet('us', [
      ['DATE', 'DESCRIPTION', 'CHARGES', 'CREDITS'],
      ['01/13/2026', 'ACME Store', 10, ''],
      ['02/05/2026', 'ACME Store', 20, ''],
    ]);
    try {
      const parsed = await new ExcelParser().parse(filePath);
      expect(parsed.transactions.map(t => day(t.transactionDate))).toEqual([
        [2026, 1, 13],
        [2026, 2, 5],
      ]);
      // The period is the span of the rows, not today.
      expect(day(parsed.metadata.dateFrom)).toEqual([2026, 1, 13]);
    } finally {
      fs.unlinkSync(filePath);
    }
  });

  it('keeps a period the sheet prints above the table', async () => {
    const filePath = await sheet('period', [
      ['Period: 01.01.2026 - 31.01.2026', '', '', ''],
      ['DATE', 'DESCRIPTION', 'CHARGES', 'CREDITS'],
      ['01/13/2026', 'ACME Store', 10, ''],
    ]);
    try {
      const parsed = await new ExcelParser().parse(filePath);
      expect(day(parsed.metadata.dateFrom)).toEqual([2026, 1, 1]);
      expect(day(parsed.metadata.dateTo)).toEqual([2026, 1, 31]);
    } finally {
      fs.unlinkSync(filePath);
    }
  });

  it('reads year-first dates as they are written', async () => {
    const filePath = await sheet('iso', [
      ['DATE', 'DESCRIPTION', 'CHARGES', 'CREDITS'],
      ['2026/01/15', 'ACME Store', 10, ''],
    ]);
    try {
      const parsed = await new ExcelParser().parse(filePath);
      expect(day(parsed.transactions[0].transactionDate)).toEqual([2026, 1, 15]);
    } finally {
      fs.unlinkSync(filePath);
    }
  });

  it('reads a side column under a header below the sheet title (#1133)', async () => {
    const filePath = await sheet('side-below', [
      ['Account statement', '', '', ''],
      ['Account: Member One', '', '', ''],
      ['Date', 'Description', 'Amount', 'Dr/Cr'],
      ['03/02/2026', 'ACME Store', 45.1, 'DR'],
      ['03/03/2026', 'Payroll Example Ltd', 2000, 'CR'],
    ]);
    try {
      const parsed = await new ExcelParser().parse(filePath);
      expect(parsed.transactions.map(t => [t.debit, t.credit])).toEqual([
        [45.1, undefined],
        [undefined, 2000],
      ]);
    } finally {
      fs.unlinkSync(filePath);
    }
  });

  it('reads the side of an unsigned amount from a Transaction Type column (#1133)', async () => {
    const filePath = await sheet('side', [
      ['Date', 'Description', 'Amount', 'Transaction Type'],
      ['03/02/2026', 'ACME Store', 45.1, 'debit'],
      ['03/03/2026', 'Payroll Example Ltd', 2000, 'credit'],
      ['03/14/2026', 'Corner Cafe', 3.5, 'debit'],
      ['Total', '', 2048.6, 'Total'],
    ]);
    try {
      const parsed = await new ExcelParser().parse(filePath);
      expect(parsed.transactions.map(t => [t.debit, t.credit])).toEqual([
        [45.1, undefined],
        [undefined, 2000],
        [3.5, undefined],
      ]);
    } finally {
      fs.unlinkSync(filePath);
    }
  });
});

describe('ExcelParser money in or out (#1133)', () => {
  const failedChecks = async (name: string, rows: unknown[][]) => {
    const xlsx = await import('xlsx');
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet(rows), 'Statement');
    const filePath = path.join(os.tmpdir(), `parser-sides-${process.pid}-${name}.xlsx`);
    xlsx.writeFile(wb, filePath);
    try {
      const parsed = await new ExcelParser().parse(filePath);
      return (parsed.checks ?? []).filter(check => !check.passed).map(check => check.code);
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  };

  it('fails the sides check for unsigned amounts with no side column', async () => {
    expect(
      await failedChecks('unsigned', [
        ['Date', 'Description', 'Amount'],
        ['03/02/2026', 'ACME Store', 45.1],
        ['03/03/2026', 'Payroll Example Ltd', 2000],
      ]),
    ).toEqual(['amount_sides']);
  });

  it('passes it for signed amounts and for separate money in and out columns', async () => {
    expect(
      await failedChecks('signed', [
        ['Date', 'Description', 'Amount'],
        ['03/02/2026', 'ACME Store', -45.1],
        ['03/03/2026', 'Payroll Example Ltd', 2000],
      ]),
    ).toEqual([]);
    expect(
      await failedChecks('split', [
        ['Date', 'Description', 'Debit', 'Credit'],
        ['03/02/2026', 'ACME Store', 45.1, ''],
        ['03/03/2026', 'Payroll Example Ltd', '', 2000],
      ]),
    ).toEqual([]);
  });
});

describe('DocxParser', () => {
  function buildDocx(bodyXml: string): string {
    const zip = new AdmZip();
    zip.addFile(
      'word/document.xml',
      Buffer.from(
        `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${bodyXml}</w:body></w:document>`,
      ),
    );
    const filePath = path.join(os.tmpdir(), `parser-test-${process.pid}.docx`);
    zip.writeZip(filePath);
    return filePath;
  }

  function table(rows: string[][]): string {
    return `<w:tbl>${rows
      .map(
        cells =>
          `<w:tr>${cells.map(c => `<w:tc><w:p><w:r><w:t>${c}</w:t></w:r></w:p></w:tc>`).join('')}</w:tr>`,
      )
      .join('')}</w:tbl>`;
  }

  it('reads the currency above its tables, never from a row (#675)', async () => {
    const rows = table([
      ['DATE', 'DESCRIPTION', 'AMOUNT'],
      ['09/15', 'TRY FITNESS CLUB', '-30.00'],
      ['09/16', 'ACME Store refund of 12 USD', '12.00'],
    ]);
    const unstated = buildDocx(`<w:p><w:r><w:t>ACME Bank statement</w:t></w:r></w:p>${rows}`);
    const parsedUnstated = await new DocxParser().parse(unstated);
    fs.unlinkSync(unstated);
    const stated = buildDocx(`<w:p><w:r><w:t>Statement in EUR</w:t></w:r></w:p>${rows}`);
    const parsedStated = await new DocxParser().parse(stated);
    fs.unlinkSync(stated);

    expect(parsedUnstated.metadata.currency).toBe('');
    expect(parsedStated.metadata.currency).toBe('EUR');
  });

  it('extracts transactions from statement tables with section-aware direction', async () => {
    const body =
      `<w:p><w:r><w:t>Statement Period: 09/01/2016 - 09/30/2016</w:t></w:r></w:p>` +
      `<w:p><w:r><w:t>DEPOSITS AND ADDITIONS</w:t></w:r></w:p>` +
      table([
        ['DATE', 'DESCRIPTION', 'AMOUNT'],
        ['09/15', 'ATM Check Deposit', '$125.00'],
        ['Total Deposits and Additions', '', '$125.00'],
      ]) +
      `<w:p><w:r><w:t>ELECTRONIC WITHDRAWALS</w:t></w:r></w:p>` +
      table([
        ['DATE', 'DESCRIPTION', 'AMOUNT'],
        ['09/30', 'Qwest Telephone', '$249.96'],
        ['Total Electronic Withdrawals', '', '$249.96'],
      ]) +
      `<w:p><w:r><w:t>DAILY ENDING BALANCE</w:t></w:r></w:p>` +
      table([
        ['DATE', 'AMOUNT'],
        ['09/15', '$15,180.80'],
      ]);
    const filePath = buildDocx(body);

    try {
      const parser = new DocxParser();
      expect(await parser.canParse(BankName.OTHER, FileType.DOCX, filePath)).toBe(true);
      const parsed = await parser.parse(filePath);
      expect(parsed.transactions).toHaveLength(2);
      const [deposit, withdrawal] = parsed.transactions;
      expect(deposit.credit).toBe(125);
      expect(deposit.transactionDate.getFullYear()).toBe(2016);
      expect(withdrawal.debit).toBe(249.96);
      // A lone Description names who was paid, as in a CSV with the same header (#1775).
      expect(withdrawal.counterpartyName).toBe('Qwest Telephone');
    } finally {
      fs.unlinkSync(filePath);
    }
  });
});
