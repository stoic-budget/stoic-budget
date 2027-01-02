import type { PdfTextRow } from '@/common/utils/pdf-parser.util';
import { readHeaderRow } from '@/modules/parsing/helpers/pdf-layout-header-row.helper';
import { type LayoutColumn, layOutRow } from '@/modules/parsing/helpers/pdf-layout-columns.helper';
import { readLayoutTransactions } from '@/modules/parsing/helpers/pdf-layout-table.helper';

/** A word is [text, x]; width is 5pt per character, height 8pt. */
type Word = [string, number];

const row = (y: number, words: Word[]): PdfTextRow => ({
  page: 1,
  y,
  text: words.map(([text]) => text).join(' '),
  items: words.map(([text, x]) => ({ text, x, y, width: text.length * 5, height: 8, page: 1 })),
});

// Headings set flush left over their columns: "Amount" ends at 330, "Balance" at 435.
// Figures are right-aligned to the column's edge: amounts end at 345, balances at 468,
// 33pt past the end of "Balance". "1,000.00" still starts under the heading;
// "960.00" starts 3pt past it.
const AMOUNT_END = 345;
const BALANCE_END = 468;
const header = row(100, [
  ['Date', 40],
  ['Description', 110],
  ['Amount', 300],
  ['Balance', 400],
]);
const columns = readHeaderRow(header) ?? [];

/** A figure right-aligned so that it ends at `end`. */
const flushRight = (text: string, end: number): Word => [text, end - text.length * 5];

const entry = (y: number, date: string, payee: string[], amount: string, balance: string) =>
  row(y, [
    [date, 40],
    ...payee.reduce<Word[]>((words, word) => {
      const previous = words[words.length - 1];
      const x = previous ? previous[1] + previous[0].length * 5 + 5 : 110;
      return [...words, [word, x]];
    }, []),
    flushRight(amount, AMOUNT_END),
    flushRight(balance, BALANCE_END),
  ]);

describe('pdf-layout-columns.helper', () => {
  it('reads the four headings the rows below are set under', () => {
    expect(columns.map(column => column.role)).toEqual(['date', 'description', 'amount', 'balance']);
  });

  it.each([
    ['960.00', 960],
    ['947.50', 947.5],
    ['5.25', 5.25],
    ['-12.50', -12.5],
    ['€47.50', 47.5],
    ['1,000.00', 1000],
    ['1000.00', 1000],
    ['12,345.67', 12345.67],
  ])('reads a balance of %s as the balance, never as text of the row (#1771)', (balance, value) => {
    const laidOut = layOutRow(
      entry(120, '03.03.2026', ['ACME', 'Store', 'purchase'], '-40.00', balance).items,
      columns,
      true,
    );
    expect(laidOut.text.description).toEqual(['ACME', 'Store', 'purchase']);
    expect(laidOut.amounts).toEqual([
      { role: 'amount', value: -40 },
      { role: 'balance', value },
    ]);
  });

  it('keeps a number that ends the payee in the description, beside a balance under 1,000', () => {
    const laidOut = layOutRow(
      entry(120, '03.03.2026', ['ACME', 'Store', '24'], '-8.00', '952.00').items,
      columns,
      true,
    );
    expect(laidOut.text.description).toEqual(['ACME', 'Store', '24']);
    expect(laidOut.amounts.map(cell => cell.role)).toEqual(['amount', 'balance']);
  });

  it('leaves a figure well past the last heading to the text, as before', () => {
    const laidOut = layOutRow(
      row(120, [['03.03.2026', 40], ['ACME', 110], ['Store', 135], ['960.00', 480]]).items,
      columns,
      true,
    );
    expect(laidOut.amounts).toEqual([]);
    expect(laidOut.text.description).toEqual(['ACME', 'Store', '960.00']);
  });

  it('keeps a narrow figure on its own side when money out and in have columns of their own', () => {
    // "Withdrawal" ends at 310, "Deposit" at 385, "Balance" at 465; figures end 32-35pt past each.
    const sides = row(100, [
      ['Date', 40],
      ['Description', 110],
      ['Withdrawal', 260],
      ['Deposit', 350],
      ['Balance', 430],
    ]);
    const transactions = readLayoutTransactions([
      sides,
      row(120, [['01.03.2026', 40], ['ACME', 110], ['Store', 135], flushRight('5.00', 342), flushRight('7.50', 500)]),
      row(140, [['02.03.2026', 40], ['Member', 110], ['One', 145], flushRight('40.00', 420), flushRight('47.50', 500)]),
    ]);
    expect(transactions.map(t => [t.description, t.debit, t.credit, t.balance])).toEqual([
      ['ACME Store', 5, undefined, 7.5],
      ['Member One', undefined, 40, 47.5],
    ]);
  });

  it('reads payees and balances apart on a statement whose balances drop under 1,000 (#1771)', () => {
    const transactions = readLayoutTransactions([
      header,
      entry(120, '01.03.2026', ['Member', 'One'], '1,000.00', '1,000.00'),
      entry(140, '02.03.2026', ['ACME', 'Store', 'purchase'], '-40.00', '960.00'),
      entry(160, '03.03.2026', ['Example', 'Cafe'], '-12.50', '947.50'),
      entry(180, '04.03.2026', ['ACME', 'Store', '24'], '-950.00', '-2.50'),
    ]);
    expect(transactions.map(t => [t.description, t.amount, t.balance])).toEqual([
      ['Member One', 1000, 1000],
      ['ACME Store purchase', -40, 960],
      ['Example Cafe', -12.5, 947.5],
      ['ACME Store 24', -950, -2.5],
    ]);
  });

  it('stops a figure past the last heading within twice the tolerance of its end', () => {
    // Starts 15pt past "Balance" (435) but ends 65pt past it.
    const laidOut = layOutRow(
      row(120, [['03.03.2026', 40], ['ACME', 110], ['Store', 135], ['1234567.00', 450]]).items,
      columns,
      true,
    );
    expect(laidOut.amounts).toEqual([]);
    expect(laidOut.text.description).toEqual(['ACME', 'Store', '1234567.00']);
  });

  describe('lines with no date of their own, under Date | Description | Amount', () => {
    // "Amount" ends at 330, the last heading: nothing bounds a figure on its right.
    const short = row(100, [
      ['Date', 40],
      ['Description', 110],
      ['Amount', 300],
    ]);
    const charge = row(120, [['01.03.2026', 40], ['ACME', 110], ['Store', 135], flushRight('-40.00', 345)]);

    it('makes no transaction of a reference number 5pt past "Amount"', () => {
      const transactions = readLayoutTransactions([
        short,
        charge,
        row(132, [['Ref', 110], ['no', 130], ['2026.12', 335]]),
      ]);
      // The reference line stays out of the description, as it does on main.
      expect(transactions.map(t => [t.description, t.amount])).toEqual([['ACME Store', -40]]);
    });

    it('keeps the digits of a card number on a continuation line', () => {
      const transactions = readLayoutTransactions([
        short,
        charge,
        row(132, [['Card', 110], ['ending', 135], ['12345678', 335]]),
      ]);
      expect(transactions.map(t => [t.description, t.amount])).toEqual([
        ['ACME Store Card ending 12345678', -40],
      ]);
    });
  });

  describe('a figure past a heading that is not that column\'s (dated row)', () => {
    // "Amount" ends at 330, the last heading.
    const short = row(100, [
      ['Date', 40],
      ['Description', 110],
      ['Amount', 300],
    ]);
    // "Amount" ends at 130; "Description" (250-305) is centred over text starting at 163.
    const centred = row(100, [
      ['Date', 40],
      ['Amount', 100],
      ['Description', 250],
    ]);

    it('keeps the amount already read when a balance with no heading follows it', () => {
      const transactions = readLayoutTransactions([
        short,
        row(120, [
          ['01.03.2026', 40],
          ['ACME', 110],
          ['Store', 135],
          flushRight('-40.00', 330),
          flushRight('960.00', 370),
        ]),
      ]);
      expect(transactions.map(t => [t.description, t.amount])).toEqual([
        ['ACME Store 960.00', -40],
      ]);
    });

    it('keeps the amount already read when the text after it opens with a figure', () => {
      const transactions = readLayoutTransactions([
        centred,
        row(120, [
          ['01.03.2026', 40],
          flushRight('40.00', 130),
          ['2026.12', 140],
          ['ACME', 180],
          ['Store', 205],
        ]),
      ]);
      expect(transactions.map(t => [t.description, t.amount])).toEqual([
        ['2026.12 ACME Store', 40],
      ]);
    });

    it('keeps the digits of a number that is no amount, after the text and before it', () => {
      const after = layOutRow(
        row(120, [['01.03.2026', 40], ['ACME', 110], ['Store', 135], ['12345678', 335]]).items,
        readHeaderRow(short) ?? [],
        true,
      );
      expect(after.text.description).toEqual(['ACME', 'Store', '12345678']);
      const before = readLayoutTransactions([
        centred,
        row(120, [
          ['01.03.2026', 40],
          flushRight('40.00', 130),
          ['12345678', 140],
          ['ACME', 185],
          ['Store', 210],
        ]),
      ]);
      expect(before.map(t => [t.description, t.amount])).toEqual([['12345678 ACME Store', 40]]);
    });

    it('does not take a second figure for an amount it could not read', () => {
      // OCR lost the decimal point of the first figure, which sits under "Amount".
      const laidOut = layOutRow(
        row(120, [['ACME', 110], ['Store', 135], flushRight('4000', 330), flushRight('960.00', 370)])
          .items,
        readHeaderRow(short) ?? [],
        true,
      );
      expect(laidOut.amounts).toEqual([]);
      expect(laidOut.text.description).toEqual(['ACME', 'Store', '960.00']);
    });

    it('leaves out the dash of an empty balance cell', () => {
      const laidOut = layOutRow(
        entry(120, '03.03.2026', ['ACME', 'Store'], '-40.00', '-').items,
        columns,
        true,
      );
      expect(laidOut.amounts).toEqual([{ role: 'amount', value: -40 }]);
      expect(laidOut.text.description).toEqual(['ACME', 'Store']);
    });
  });

  describe('money on a line that does not print its own date (#1771)', () => {
    it('reads the balance of the second payment of a day', () => {
      const transactions = readLayoutTransactions([
        header,
        entry(120, '02.03.2026', ['ACME', 'Store'], '-40.00', '960.00'),
        row(134, [
          ['Example', 110],
          ['Cafe', 150],
          flushRight('-12.50', AMOUNT_END),
          flushRight('947.50', BALANCE_END),
        ]),
      ]);
      expect(transactions.map(t => [t.description, t.amount, t.balance])).toEqual([
        ['ACME Store', -40, 960],
        ['Example Cafe', -12.5, 947.5],
      ]);
    });

    it.each([
      ['on the next line', 134],
      ['wrapped within the cell', 125],
    ])('reads the balance when the date heads the row and its money is %s', (_name, y) => {
      const transactions = readLayoutTransactions([
        header,
        row(120, [['02.03.2026', 40], ['ACME', 110], ['Store', 135]]),
        row(y, [['Branch', 110], flushRight('-40.00', AMOUNT_END), flushRight('960.00', BALANCE_END)]),
      ]);
      expect(transactions.map(t => [t.description, t.amount, t.balance])).toEqual([
        ['ACME Store Branch', -40, 960],
      ]);
    });

    it('reads both figures when each starts past its own heading', () => {
      // Amounts end 32pt past "Amount" (330), balances 33pt past "Balance" (435).
      const transactions = readLayoutTransactions([
        header,
        entry(120, '02.03.2026', ['ACME', 'Store'], '-1,040.00', '1,960.00'),
        row(134, [['Example', 110], ['Cafe', 150], flushRight('5.00', 362), flushRight('955.00', BALANCE_END)]),
      ]);
      expect(transactions.map(t => [t.description, t.amount, t.balance])).toEqual([
        ['ACME Store', -1040, 1960],
        ['Example Cafe', 5, 955],
      ]);
    });
  });

  it('leaves a figure that would run into the next heading to the text', () => {
    // "Amount" ends at 130, "Activity" starts at 160.
    const activity = readHeaderRow(row(100, [['Date', 40], ['Amount', 100], ['Activity', 160]])) ?? [];
    expect(activity.map(column => column.role)).toEqual(['date', 'amount', 'description']);
    const fits = layOutRow(row(120, [['Aug', 40], ['30', 60], ['5.00', 135]]).items, activity, true);
    expect(fits.amounts).toEqual([{ role: 'amount', value: 5 }]);
    const crosses = layOutRow(
      row(120, [['Aug', 40], ['30', 60], ['12,345.67', 135], ['ACME', 185]]).items,
      activity,
      true,
    );
    expect(crosses.amounts).toEqual([]);
    expect(crosses.text.description).toEqual(['12,345.67', 'ACME']);
  });

  it('leaves a figure past an area drawn by hand to the text', () => {
    const drawn: LayoutColumn[] = [
      { role: 'date', x0: 33, x1: 89, marked: true },
      { role: 'description', x0: 72, x1: 252, marked: true },
      { role: 'debit', x0: 245, x1: 314, marked: true },
    ];
    const items = row(120, [['02.03.2026', 33], ['ACME', 110], ['Store', 135], ['960.00', 320]]).items;
    const laidOut = layOutRow(items, drawn, true);
    expect(laidOut.amounts).toEqual([]);
    expect(laidOut.text.description).toEqual(['ACME', 'Store', '960.00']);
    // The same edges read from headings take it.
    const headed = drawn.map(({ marked: _marked, ...column }) => column);
    expect(layOutRow(items, headed, true).amounts).toEqual([{ role: 'debit', value: 960 }]);
  });

  it('still leaves a narrow balance unread when a column no heading knows follows it (known limit)', () => {
    // "Br" opens an "other" column right where "Balance" ends (436): no room past it.
    const branch = row(100, [
      ['Date', 40],
      ['Description', 110],
      ['Amount', 300],
      ['Balance', 400],
      ['Br', 490],
    ]);
    expect(readHeaderRow(branch)?.map(column => column.role)).toEqual([
      'date',
      'description',
      'amount',
      'balance',
      'other',
    ]);
    const transactions = readLayoutTransactions([
      branch,
      row(120, [
        ['02.03.2026', 40],
        ['ACME', 110],
        ['Store', 135],
        ['purchase', 165],
        flushRight('-40.00', AMOUNT_END),
        flushRight('960.00', BALANCE_END),
        ['01', 490],
      ]),
    ]);
    expect(transactions.map(t => [t.description, t.amount, t.balance])).toEqual([
      ['ACME Store purchase', -40, undefined],
    ]);
  });
});
