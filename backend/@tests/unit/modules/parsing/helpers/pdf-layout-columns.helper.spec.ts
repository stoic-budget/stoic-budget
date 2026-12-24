import type { PdfTextRow } from '@/common/utils/pdf-parser.util';
import { readHeaderRow } from '@/modules/parsing/helpers/pdf-layout-header-row.helper';
import { layOutRow } from '@/modules/parsing/helpers/pdf-layout-columns.helper';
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
    );
    expect(laidOut.text.description).toEqual(['ACME', 'Store', '24']);
    expect(laidOut.amounts.map(cell => cell.role)).toEqual(['amount', 'balance']);
  });

  it('leaves a figure well past the last heading to the text, as before', () => {
    const laidOut = layOutRow(
      row(120, [['03.03.2026', 40], ['ACME', 110], ['Store', 135], ['960.00', 480]]).items,
      columns,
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
});
