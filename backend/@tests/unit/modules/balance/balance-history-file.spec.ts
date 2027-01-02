import { readBalanceHistoryFile } from '@/modules/balance/balance-history-file';
import { BadRequestException } from '@nestjs/common';
import * as xlsx from 'xlsx';

const csv = (text: string) => Buffer.from(text, 'utf8');

describe('readBalanceHistoryFile', () => {
  it('reads a plain date and amount export', () => {
    const rows = readBalanceHistoryFile(
      csv('Date,Balance\n2026-01-10,1000\n2026-02-10,1250.50\n'),
    );

    expect(rows).toEqual([
      { date: '2026-01-10', amount: 1000, currency: undefined },
      { date: '2026-02-10', amount: 1250.5, currency: undefined },
    ]);
  });

  it('takes the day the file says, whatever the timezone', () => {
    const rows = readBalanceHistoryFile(csv('Дата,Сумма,Валюта\n10.01.2026,"1 234,56",EUR\n'));

    expect(rows).toEqual([{ date: '2026-01-10', amount: 1234.56, currency: 'EUR' }]);
  });

  it('reads a dotted two-digit year day first', () => {
    const rows = readBalanceHistoryFile(csv('Date,Balance\n05.11.25,1000\n15.11.25,1250\n'));

    expect(rows.map(row => row.date)).toEqual(['2025-11-05', '2025-11-15']);
  });

  it('reads a number written with an exponent as that number', () => {
    const rows = readBalanceHistoryFile(csv('Date,Balance\n2026-01-10,1e3\n2026-02-10,1.5E+3\n'));

    expect(rows.map(row => row.amount)).toEqual([1000, 1500]);
  });

  it('skips the note at the bottom instead of refusing the whole file', () => {
    const rows = readBalanceHistoryFile(
      csv('Date,Amount\n2026-01-10,1000\nExported from Mint,\n'),
    );

    expect(rows).toEqual([{ date: '2026-01-10', amount: 1000, currency: undefined }]);
  });

  it('reads a CSV saved by Excel as "CSV UTF-8", which starts with a byte order mark', () => {
    const rows = readBalanceHistoryFile(csv('\uFEFFDate,Balance\n2026-02-10,1250.50\n'));

    expect(rows).toEqual([{ date: '2026-02-10', amount: 1250.5, currency: undefined }]);
    // A Cyrillic header and currency in such a file come through as written.
    const ru = readBalanceHistoryFile(csv('\uFEFFДата,Баланс,Валюта\n2026-02-10,1250.50,₽\n'));
    expect(ru).toEqual([{ date: '2026-02-10', amount: 1250.5, currency: '₽' }]);
  });

  it('finds the header row below a title and a blank line', () => {
    const expected = [{ date: '2026-02-10', amount: 1250.5, currency: 'EUR' }];

    expect(
      readBalanceHistoryFile(csv('ACME Bank - balance history\n\nDate,Balance,Currency\n2026-02-10,1250.50,EUR\n')),
    ).toEqual(expected);
    expect(readBalanceHistoryFile(csv('\nDate,Balance,Currency\n2026-02-10,1250.50,EUR\n'))).toEqual(expected);

    const book = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(
      book,
      xlsx.utils.aoa_to_sheet([
        ['Member One - savings'],
        [],
        ['Date', 'Balance', 'Currency'],
        ['2026-02-10', 1250.5, 'EUR'],
      ]),
      'Sheet1',
    );
    expect(readBalanceHistoryFile(xlsx.write(book, { type: 'buffer', bookType: 'xlsx' }))).toEqual(expected);
  });

  it('finds the header row of a table that does not start at A1', () => {
    // Built by hand: aoa_to_sheet starts every sheet at A1 in some SheetJS versions.
    const sheet: xlsx.WorkSheet = {
      '!ref': 'A3:B6',
      A3: { t: 's', v: 'Member One - savings' },
      A5: { t: 's', v: 'Date' },
      B5: { t: 's', v: 'Balance' },
      A6: { t: 's', v: '2026-02-10' },
      B6: { t: 'n', v: 5 },
    };
    const book = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(book, sheet, 'Sheet1');

    expect(readBalanceHistoryFile(xlsx.write(book, { type: 'buffer', bookType: 'xlsx' }))).toEqual([
      { date: '2026-02-10', amount: 5, currency: undefined },
    ]);
  });

  it('looks for the header in the top 20 rows only', () => {
    const above = (lines: number) => 'Note\n'.repeat(lines);
    const table = 'Date,Balance\n2026-02-10,5\n';

    expect(readBalanceHistoryFile(csv(above(19) + table))).toHaveLength(1);
    expect(() => readBalanceHistoryFile(csv(above(20) + table))).toThrow(BadRequestException);
  });

  it('says what the file is missing when there is no amount column', () => {
    expect(() => readBalanceHistoryFile(csv('Date,Note\n2026-01-10,hello\n'))).toThrow(
      BadRequestException,
    );
  });

  it('refuses a file with no dated amounts in it at all', () => {
    expect(() => readBalanceHistoryFile(csv('Date,Amount\nnot a date,not a number\n'))).toThrow(
      BadRequestException,
    );
  });

  it('keeps a comma decimal in a CSV instead of reading it as grouping', () => {
    const rows = readBalanceHistoryFile(
      csv('Date;Amount\n2026-01-31;1234,56\n2026-02-28;-0,75\n2026-03-31;1.234,56\n'),
    );

    expect(rows.map(row => row.amount)).toEqual([1234.56, -0.75, 1234.56]);
  });

  it('takes a spreadsheet number cell as the number it is', () => {
    const book = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(
      book,
      xlsx.utils.aoa_to_sheet([
        ['Date', 'Amount'],
        ['2026-01-31', 1.125],
        ['2026-02-28', 2345.678],
      ]),
      'Sheet1',
    );
    const rows = readBalanceHistoryFile(xlsx.write(book, { type: 'buffer', bookType: 'xlsx' }));

    expect(rows.map(row => row.amount)).toEqual([1.125, 2345.678]);
  });

  it('reads a short slash date day first, as typed, whatever the day', () => {
    const rows = readBalanceHistoryFile(csv('Date,Balance\n05/11/25,1000\n15/11/25,1250\n'));

    expect(rows.map(row => row.date)).toEqual(['2025-11-05', '2025-11-15']);
  });

  it('reads a US column month first, as its days over 12 show', () => {
    const rows = readBalanceHistoryFile(
      csv('Date,Balance\n11/05/2025,1000\n11/15/2025,1250\n05/13/25,1300\n'),
    );

    expect(rows.map(row => row.date)).toEqual(['2025-11-05', '2025-11-15', '2025-05-13']);
  });

  it('reads an unpadded day-first column day first, and skips a day the month lacks', () => {
    const rows = readBalanceHistoryFile(
      csv('Date,Balance\n5/11/2025,1000\n15/11/2025,1250\n31/02/2025,1300\n'),
    );

    expect(rows.map(row => row.date)).toEqual(['2025-11-05', '2025-11-15']);
  });

  it('still takes a real spreadsheet date cell as its day', () => {
    const book = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(
      book,
      xlsx.utils.aoa_to_sheet([['Date', 'Amount'], [new Date(2026, 0, 31), 10]], { cellDates: true }),
      'Sheet1',
    );
    const rows = readBalanceHistoryFile(xlsx.write(book, { type: 'buffer', bookType: 'xlsx' }));

    expect(rows.map(row => row.date)).toEqual(['2026-01-31']);
  });

  it('keeps an ISO day west of UTC', () => {
    const zone = process.env.TZ;
    process.env.TZ = 'America/Sao_Paulo';
    try {
      expect(readBalanceHistoryFile(csv('Date,Amount\n2026-01-31,10\n'))[0].date).toBe(
        '2026-01-31',
      );
    } finally {
      if (zone === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = zone;
      }
    }
  });
});
