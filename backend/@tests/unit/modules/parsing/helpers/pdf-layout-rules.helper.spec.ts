import type { PdfTextRow } from '@/common/utils/pdf-parser.util';
import {
  failedChecks,
  pickByChecks,
  ROW_RULES,
  withSidesTried,
} from '@/modules/parsing/helpers/pdf-layout-rules.helper';
import { readLayoutTransactions } from '@/modules/parsing/helpers/pdf-layout-table.helper';

/** A word is [text, x]; width is 5pt per character, height 8pt. */
type Word = [string, number];

const row = (y: number, words: Word[]): PdfTextRow => ({
  page: 1,
  y,
  text: words.map(([text]) => text).join(' '),
  items: words.map(([text, x]) => ({ text, x, y, width: text.length * 5, height: 8, page: 1 })),
});

// Right edges: Withdrawal 340, Deposit 430, Balance 520.
const header = row(100, [
  ['Date', 40],
  ['Description', 110],
  ['Withdrawal', 290],
  ['Deposit', 395],
  ['Balance', 485],
]);

// The day's second payment sits far below the first, past a printed note:
// too far for the next line of the same day, so only the `money` rule reads it.
const spaced = [
  header,
  row(120, [['01/09/2026', 40], ['Opening', 110], ['balance', 150], ['1,000.00', 480]]),
  row(140, [['02/09/2026', 40], ['ACME', 110], ['Store', 135], ['12.50', 315], ['987.50', 490]]),
  row(180, [['ACME', 110], ['Cafe', 135], ['7.50', 320], ['980.00', 490]]),
  row(200, [['03/09/2026', 40], ['Salary', 110], ['100.00', 400], ['1,080.00', 480]]),
];

describe('pdf-layout-rules.helper', () => {
  it('reads the rows under each rule, the usual one first', () => {
    expect(ROW_RULES[0]).toBe('dated');
    const [dated, strict, money] = ROW_RULES.map(rows => readLayoutTransactions(spaced, { rows }));
    expect(dated.map(t => t.description)).toEqual(['ACME Store', 'Salary']);
    expect(strict.map(t => t.description)).toEqual(['ACME Store', 'Salary']);
    expect(money.map(t => [t.dateText, t.description, t.debit])).toEqual([
      ['02/09/2026', 'ACME Store', 12.5],
      ['02/09/2026', 'ACME Cafe', 7.5],
      ['03/09/2026', 'Salary', undefined],
    ]);
  });

  it('keeps the reading the running balance agrees with', () => {
    const readings = ROW_RULES.map(rows => readLayoutTransactions(spaced, { rows }));
    expect(failedChecks(readings[0], '')).toBe(1);
    expect(failedChecks(readings[2], '')).toBe(0);
    expect(pickByChecks(readings, '')).toBe(readings[2]);
  });

  it('keeps the usual reading on a tie, and a reading of rows the figures hold over none', () => {
    const usual = readLayoutTransactions(spaced.slice(0, 3));
    const same = readLayoutTransactions(spaced.slice(0, 3), { rows: 'money' });
    expect(pickByChecks([usual, same], '')).toBe(usual);
    // Rows the running balance holds win over none.
    const held = readLayoutTransactions(spaced, { rows: 'money' });
    expect(pickByChecks([[], held], '')).toBe(held);
  });

  it('holds a reading to the money out the statement prints', () => {
    // No running balance on the rows: only the printed sum tells the readings apart.
    const unbalanced = [
      header,
      row(140, [['02/09/2026', 40], ['ACME', 110], ['Store', 135], ['12.50', 315]]),
      row(180, [['ACME', 110], ['Cafe', 135], ['7.50', 320]]),
    ];
    const [dated, , money] = ROW_RULES.map(rows => readLayoutTransactions(unbalanced, { rows }));
    const printed = 'Money out 20.00';
    expect(failedChecks(dated, printed)).toBe(1);
    expect(failedChecks(money, printed)).toBe(0);
  });

  it('dates the day\'s later rows by a date printed on a line without money', () => {
    // "03/09/2026 Card payment" names the day; its sums stand on lines of their own below.
    const daily = [
      header,
      row(120, [['02/09/2026', 40], ['ACME', 110], ['Store', 135], ['12.50', 315], ['987.50', 490]]),
      row(140, [['03/09/2026', 40], ['Card', 110], ['payment', 135]]),
      row(150, [['ACME', 110], ['Cafe', 135], ['7.50', 320], ['980.00', 490]]),
      row(190, [['ACME', 110], ['Books', 135], ['5.00', 320], ['975.00', 490]]),
    ];
    expect(readLayoutTransactions(daily, { rows: 'money' }).map(t => [t.dateText, t.debit])).toEqual([
      ['02/09/2026', 12.5],
      ['03/09/2026', 7.5],
      ['03/09/2026', 5],
    ]);
  });

  it('takes no note under a dated opening balance for a row: the day\'s rows print their balance', () => {
    const noted = [
      header,
      row(120, [['02/09/2026', 40], ['Opening', 110], ['balance', 150], ['1,000.00', 480]]),
      row(132, [['Pending', 110], ['authorisation', 150], ['30.00', 315]]),
      row(150, [['03/09/2026', 40], ['ACME', 110], ['Store', 135], ['12.50', 315], ['987.50', 490]]),
    ];
    expect(readLayoutTransactions(noted).map(t => [t.dateText, t.description])).toEqual([
      ['03/09/2026', 'ACME Store'],
    ]);
  });

  it('dates the rows under a dated opening balance by its date', () => {
    const opened = [
      header,
      row(120, [['02/09/2026', 40], ['Opening', 110], ['balance', 150], ['1,000.00', 480]]),
      row(132, [['ACME', 110], ['Store', 135], ['12.50', 315], ['987.50', 490]]),
      row(144, [['ACME', 110], ['Cafe', 135], ['7.50', 320], ['980.00', 490]]),
    ];
    expect(readLayoutTransactions(opened).map(t => [t.dateText, t.description, t.debit])).toEqual([
      ['02/09/2026', 'ACME Store', 12.5],
      ['02/09/2026', 'ACME Cafe', 7.5],
    ]);
  });

  it('dates no line under a balance printed in a summary, outside the balance column', () => {
    const summary = [
      row(80, [['Date', 40], ['Description', 110], ['Amount', 310]]),
      row(92, [['02/09/2026', 40], ['Beginning', 110], ['Balance', 160], ['1,000.00', 300]]),
      row(104, [['2', 110], ['Credits', 120], ['this', 160], ['period', 185], ['120.00', 310]]),
    ];
    expect(readLayoutTransactions(summary)).toEqual([]);
  });

  it('reads sums printed under their text, the date once a day', () => {
    const stacked = [
      header,
      row(120, [['02/09/2026', 40], ['Opening', 110], ['balance', 150], ['1,000.00', 480]]),
      row(140, [['03/09/2026', 40], ['Rate', 110], ['notice', 135]]),
      row(152, [['Transfer', 110], ['one', 155]]),
      row(164, [['20.00', 315]]),
      row(176, [['Transfer', 110], ['two', 155]]),
      row(188, [['30.00', 315], ['950.00', 490]]),
      row(200, [['04/09/2026', 40], ['Member', 110], ['One', 145]]),
      row(212, [['Salary', 110]]),
      row(224, [['100.00', 400], ['1,050.00', 480]]),
    ];
    const readings = ROW_RULES.map(rows => readLayoutTransactions(stacked, { rows }));
    const best = pickByChecks(readings, 'Total debits 50.00');
    expect(best.map(t => [t.dateText, t.debit, t.credit, t.balance])).toEqual([
      ['03/09/2026', 20, undefined, undefined],
      ['03/09/2026', 30, undefined, 950],
      ['04/09/2026', undefined, 100, 1050],
    ]);
    expect(best.map(t => t.description)).toEqual([
      'Rate notice Transfer one',
      'Transfer two',
      'Member One Salary',
    ]);
  });

  it('holds a reading to the balances the statement opens and closes with', () => {
    // The day's first payment stands right under its date, its balance only on the last one:
    // the usual rule misses it, and nothing on the rows themselves tells.
    const missed = [
      header,
      row(120, [['02/09/2026', 40], ['Card', 110]]),
      row(132, [['ACME', 110], ['Store', 135]]),
      row(170, [['ACME', 110], ['Cafe', 135], ['12.50', 315]]),
      row(210, [['ACME', 110], ['Books', 135], ['7.50', 320], ['980.00', 490]]),
      row(230, [['03/09/2026', 40], ['Salary', 110], ['100.00', 400], ['1,080.00', 480]]),
    ];
    const text = 'Opening balance 1,000.00\nClosing balance 1,080.00';
    const readings = ROW_RULES.map(rows => readLayoutTransactions(missed, { rows }));
    expect(readings[0].map(t => t.description)).toEqual(['Salary']);
    expect(pickByChecks(readings, text).map(t => t.debit ?? t.credit)).toEqual([12.5, 7.5, 100]);
  });

  it('prefers the reading that all but reaches the closing balance when neither does', () => {
    // A cent of rounding keeps both from it: one misses by that, the other by a whole row.
    const missed = readLayoutTransactions(spaced.slice(0, 3));
    const whole = readLayoutTransactions(spaced.slice(0, 4), { rows: 'money' });
    const plain = (rows: typeof missed) => rows.map(({ balance: _, ...row }) => row);
    const text = 'Opening balance 1,000.00\nClosing balance 979.99';
    expect(failedChecks(plain(missed), text)).toBe(failedChecks(plain(whole), text));
    expect(pickByChecks([plain(missed), plain(whole)], text)).toHaveLength(2);
    // Half as far is no sign: the usual reading stays.
    const far = 'Opening balance 1,000.00\nClosing balance 970.00';
    expect(pickByChecks([plain(missed), plain(whole)], far)).toHaveLength(1);
  });

  it('opens no row for a sum of zero printed under its text', () => {
    const empty = [
      header,
      row(120, [['02/09/2026', 40], ['ACME', 110], ['Store', 135]]),
      row(132, [['0.00', 320]]),
    ];
    expect(readLayoutTransactions(empty, { rows: 'above' })).toEqual([]);
  });

  it('signs a bare amount column by the running balance beside it', () => {
    // Only words tell the sides ("Card", "Salary"); the balance tells them too.
    const bare = [
      row(100, [['Date', 40], ['Description', 110], ['Amount', 395], ['Balance', 485]]),
      row(120, [['02/09/2026', 40], ['Card', 110], ['12.50', 400], ['987.50', 490]]),
      row(140, [['03/09/2026', 40], ['Salary', 110], ['100.00', 395], ['1,087.50', 480]]),
      row(160, [['04/09/2026', 40], ['Card', 110], ['7.50', 405], ['1,080.00', 480]]),
    ];
    const usual = readLayoutTransactions(bare);
    const text = 'Opening balance 1,000.00';
    const best = pickByChecks(withSidesTried([usual], text), text);
    expect(best.map(t => [t.debit, t.credit])).toEqual([
      [12.5, undefined],
      [undefined, 100],
      [7.5, undefined],
    ]);
    // One row the balance does not explain leaves the others signed by theirs.
    const odd = [...usual, { ...usual[2], amount: 9.99, balance: 5000 }];
    expect(pickByChecks(withSidesTried([odd], text), text).map(t => [t.debit, t.credit])).toEqual([
      [12.5, undefined],
      [undefined, 100],
      [7.5, undefined],
      [undefined, undefined],
    ]);
    // Amounts that print their sign keep it.
    const signed = [{ ...usual[0], amount: -12.5 }, ...usual.slice(1)];
    expect(withSidesTried([signed], text)).toEqual([signed]);
  });

  it("signs a card's bare amount column by what is owed: it rises with a purchase", () => {
    const card = [
      row(100, [['Date', 40], ['Description', 110], ['Amount', 395], ['Balance', 485]]),
      row(120, [['02/09/2026', 40], ['ACME', 110], ['12.50', 400], ['112.50', 490]]),
      row(140, [['03/09/2026', 40], ['Books', 110], ['50.00', 400], ['162.50', 490]]),
      row(160, [['14/09/2026', 40], ['Payment', 110], ['thank', 150], ['you', 180], ['20.00', 400], ['142.50', 490]]),
      row(180, [['15/09/2026', 40], ['Cafe', 110], ['17.50', 400], ['160.00', 490]]),
    ];
    const text = 'Credit card statement\nMinimum payment due 25.00\nCredit limit 5,000.00\nPrevious balance 100.00\nNew balance 160.00';
    const best = pickByChecks(withSidesTried([readLayoutTransactions(card)], text), text);
    expect(best.map(t => [t.debit, t.credit])).toEqual([
      [12.5, undefined],
      [50, undefined],
      [undefined, 20],
      [17.5, undefined],
    ]);
  });

  it('signs a card that prints what is owed below zero as an account: it falls with a purchase', () => {
    const owed = [
      row(100, [['Date', 40], ['Description', 110], ['Amount', 395], ['Balance', 485]]),
      row(120, [['02/09/2026', 40], ['ACME', 110], ['40.00', 400], ['-1,040.00', 480]]),
      row(140, [['14/09/2026', 40], ['Payment', 110], ['thank', 150], ['you', 180], ['200.00', 395], ['-840.00', 485]]),
      row(160, [['15/09/2026', 40], ['Cafe', 110], ['15.00', 400], ['-855.00', 485]]),
    ];
    const text = 'Credit card statement\nMinimum payment due 25.00\nCredit limit 5,000.00\nPrevious balance -1,000.00\nNew balance -855.00';
    const best = pickByChecks(withSidesTried([readLayoutTransactions(owed)], text), text);
    expect(best.map(t => [t.debit, t.credit])).toEqual([
      [40, undefined],
      [undefined, 200],
      [15, undefined],
    ]);
  });

  it('invents no row out of a note on a statement that reads none', () => {
    // Nothing on these pages moved money, and nothing printed holds a reading to that.
    const quiet = [
      header,
      row(120, [['30/09/2026', 40], ['No', 110], ['transactions', 125], ['this', 190], ['period', 215]]),
      row(140, [['Your', 110], ['overdraft', 135], ['limit', 185]]),
      row(152, [['500.00', 395]]),
      row(400, [['Protected', 110], ['up', 160], ['to', 175], ['85,000.00', 390]]),
    ];
    const readings = ROW_RULES.map(rows => readLayoutTransactions(quiet, { rows }));
    expect(pickByChecks(readings, '')).toEqual([]);
    // Balances printed and equal agree with reading nothing: the note is still no row.
    const still = 'Opening balance 1,000.00\nClosing balance 1,000.00';
    expect(pickByChecks(readings, still)).toEqual([]);
  });

  it('keeps the rows the balances hold over none, though a row is still missing', () => {
    // The closing balance shows a row is short; reading nothing would lose the rest.
    const missed = readLayoutTransactions(spaced.slice(0, 3)).map(({ balance: _, ...row }) => row);
    const text = 'Opening balance 1,000.00\nClosing balance 970.00';
    expect(failedChecks(missed, text)).toBe(1);
    expect(pickByChecks([[], missed], text)).toEqual(missed);
  });
});
