import { describe, expect, it } from 'vitest';
import {
  canTeach,
  canTeachReview,
  hasTextUnderText,
  isAreaBigEnough,
  missingGroups,
  nextTag,
  rectBetween,
  regionWarning,
  regionWarnings,
  type TeachRegion,
  withRegion,
  wordsInRegion,
} from './teach-utils';

const area = (tag: TeachRegion['tag'], x0 = 0, x1 = 10): TeachRegion => ({
  tag,
  page: 1,
  x0,
  y0: 0,
  x1,
  y1: 10,
});

describe('teach-utils', () => {
  it('offers teaching for a PDF the parser failed on or read wrong, not for one it read', () => {
    const pdf = { fileType: 'pdf', status: 'error' };
    expect(canTeach(pdf)).toBe(true);
    expect(canTeach({ ...pdf, fileType: 'csv' })).toBe(false);
    expect(canTeach({ ...pdf, source: 'scan' })).toBe(false);
    expect(canTeach({ ...pdf, status: 'completed' })).toBe(false);
    // Locked with a password: nothing to mark until it is unlocked.
    expect(canTeach({ ...pdf, parsingDetails: { passwordRequired: true } })).toBe(false);
    // Damaged: it has no page to mark.
    expect(canTeach({ ...pdf, parsingDetails: { fileDamaged: true } })).toBe(false);
    expect(canTeach({ ...pdf, parsingDetails: { fileUnreadable: true } })).toBe(false);
    const review = (code: string) => ({
      ...pdf,
      status: 'needs_review',
      parsingDetails: { validation: { reasonCodes: [code] } },
    });
    expect(canTeach(review('nothing_extracted'))).toBe(true);
    expect(canTeach(review('balance_chain'))).toBe(true);
    // The list keeps the sum of a statement whose balance does not reconcile.
    expect(canTeach(review('balance_mismatch'))).toBe(false);
  });

  it('offers teaching beside confirming when rows may be missing or misread', () => {
    const review = (code: string, over = {}) => ({
      fileType: 'pdf',
      status: 'needs_review',
      parsingDetails: { validation: { reasonCodes: [code] } },
      ...over,
    });
    for (const code of ['balance_chain', 'balance_mismatch', 'printed_balances', 'rows_dropped']) {
      expect(canTeachReview(review(code)), code).toBe(true);
    }
    expect(canTeachReview(review('dates_in_period'))).toBe(false);
    expect(canTeachReview(review('balance_mismatch', { fileType: 'csv' }))).toBe(false);
    expect(canTeachReview(review('balance_mismatch', { source: 'scan' }))).toBe(false);
    expect(canTeachReview(review('balance_mismatch', { status: 'completed' }))).toBe(false);
  });

  it('names the groups still to mark and draws the first of them next', () => {
    expect(missingGroups([])).toEqual([['date'], ['description'], ['debit', 'credit', 'amount']]);
    const marked = [area('date'), area('credit')];
    expect(missingGroups(marked)).toEqual([['description']]);
    expect(nextTag(marked, 'credit')).toBe('description');
    expect(nextTag([...marked, area('description')], 'balance')).toBe('balance');
  });

  it('takes the words whose middle lies inside an area on its page', () => {
    const word = { text: 'Date', page: 1, x: 2, y: 2, width: 6, height: 4, line: 0, opensDate: false };
    expect(wordsInRegion([word], area('date', 0, 10))).toEqual([word]);
    expect(wordsInRegion([word], area('date', 0, 4))).toEqual([]);
    expect(wordsInRegion([{ ...word, page: 2 }], area('date', 0, 10))).toEqual([]);
  });

  it('turns a drag either way into an area, and a click into none', () => {
    const rect = rectBetween({ x: 30, y: 40 }, { x: 10, y: 5 });
    expect(rect).toEqual({ x0: 10, y0: 5, x1: 30, y1: 40 });
    expect(isAreaBigEnough(rect)).toBe(true);
    expect(isAreaBigEnough(rectBetween({ x: 10, y: 10 }, { x: 11, y: 30 }))).toBe(false);
  });

  it('adds a column drawn again, and moves a figure printed once', () => {
    const first = area('date', 0, 10);
    const second = area('date', 20, 30);
    expect(withRegion([first, area('credit')], second)).toEqual([first, area('credit'), second]);
    expect(withRegion([area('skip')], area('skip', 5, 9))).toHaveLength(2);
    const opening = area('openingBalance', 0, 10);
    const moved = area('openingBalance', 20, 30);
    expect(withRegion([opening, area('credit')], moved)).toEqual([area('credit'), moved]);
  });

  it('warns of a column tag off the table and a one-figure tag over a column', () => {
    const word = (text: string, x: number, y: number, opensDate = false) => ({
      text,
      page: 1,
      x,
      y,
      width: 20,
      height: 6,
      line: y,
      opensDate,
    });
    const words = [
      word('Northwind', 40, 20),
      // "02 Sep": the parser's reading of the line decides, not the word's shape.
      word('02', 40, 100, true),
      word('Sep', 55, 100),
      word('ACME', 120, 100),
      word('987.50', 300, 100),
      word('03', 40, 120, true),
      word('Sep', 55, 120),
      word('1,087.50', 300, 120),
    ];
    const on = (tag: TeachRegion['tag'], x0: number, y0: number, x1: number, y1: number) => ({
      tag,
      page: 1,
      x0,
      y0,
      x1,
      y1,
    });
    expect(regionWarning(on('date', 30, 10, 80, 30), words)).toBe('notColumn');
    expect(regionWarning(on('date', 30, 95, 80, 130), words)).toBeNull();
    // A cell of a transaction row is enough: its line starts with a date.
    expect(regionWarning(on('description', 110, 95, 150, 108), words)).toBeNull();
    expect(regionWarning(on('closingBalance', 290, 95, 330, 130), words)).toBe('notOneFigure');
    expect(regionWarning(on('closingBalance', 290, 115, 330, 130), words)).toBeNull();

    // The date printed right of the text: the lines start with the description.
    const dateRight = [
      word('ACME', 40, 100),
      word('02', 200, 100, true),
      word('Sep', 215, 100),
      word('987.50', 300, 100),
    ];
    const date = on('date', 195, 95, 240, 108);
    const description = on('description', 35, 95, 80, 108);
    expect(regionWarning(date, dateRight, false, [date, description])).toBeNull();
    expect(regionWarning(description, dateRight, false, [date, description])).toBeNull();
    // Until the Date area is drawn, a line counts only when it starts with a date.
    expect(regionWarning(description, dateRight, false, [description])).toBe('notColumn');
    // A Date area over a word that opens no date makes no line a transaction row.
    const misplaced = on('date', 35, 95, 80, 108);
    expect(regionWarning(description, dateRight, false, [misplaced, description])).toBe(
      'notColumn',
    );
    // A Date area over a date in a summary line, with no description left of it, is no column.
    const period = [word('Period', 40, 40), word('01-10-2025', 120, 40, true)];
    const overPeriod = on('date', 115, 35, 175, 48);
    expect(regionWarning(overPeriod, period, false, [overPeriod])).toBe('notColumn');
    // The Date area counts on its own lines: a heading above it is no transaction row.
    const heading = [word('Period', 40, 40), word('31', 200, 40, true)];
    const overHeading = on('description', 35, 35, 80, 48);
    expect(
      regionWarning(overHeading, [...heading, ...dateRight], false, [overHeading, date]),
    ).toBe('notColumn');
    // The first word under the Date area decides: a description reaching into it opens no date.
    const reaching = [word('ACME', 40, 100), word('Storefront', 180, 100), word('02', 205, 100, true)];
    expect(regionWarning(date, reaching, false, [description, date])).toBe('notColumn');
  });

  it('does not warn of a column the parser keeps: blank cells, a number first, a date once a day', () => {
    const word = (text: string, x: number, line: number, opensDate = false) => ({
      text,
      page: 1,
      x,
      y: line * 20,
      width: 20,
      height: 6,
      line,
      opensDate,
    });
    const on = (tag: TeachRegion['tag'], x0: number, x1: number, from: number, to: number) => ({
      tag,
      page: 1,
      x0,
      x1,
      y0: from * 20 - 2,
      y1: to * 20 + 8,
    });
    const row = [word('02-09-2025', 40, 5, true), word('ACME', 120, 5), word('12.50', 300, 5)];
    // No money in on the marked rows: the column is there all the same.
    expect(regionWarning(on('credit', 220, 260, 5, 5), row)).toBeNull();
    // Beside no row at all it is no column.
    expect(regionWarning(on('credit', 220, 260, 8, 8), row)).toBe('notColumn');

    // "S1001  02-09-2025  ACME": the row's number stands before its date.
    const numbered = [word('S1001', 10, 5), ...row];
    const date = on('date', 38, 70, 5, 5);
    const description = on('description', 110, 180, 5, 5);
    expect(regionWarning(date, numbered, false, [date, description])).toBeNull();
    expect(regionWarning(description, numbered, false, [date, description])).toBeNull();

    // The day's second payment prints no date.
    const later = [word('Northwind', 120, 6), word('7.10', 300, 6)];
    const under = on('description', 110, 180, 6, 6);
    expect(regionWarning(under, [...row, ...later], false, [under])).toBeNull();
    // A line without money under the dated one, or one above it, is no row.
    expect(regionWarning(under, [...row, later[0]], false, [under])).toBe('notColumn');
    const above = on('description', 110, 180, 4, 4);
    const title = [word('Northwind', 120, 4), word('7.10', 300, 4)];
    expect(regionWarning(above, [...title, ...row], false, [above])).toBe('notColumn');
  });

  it('gathers the warnings of all areas into one per kind, each tag named once', () => {
    const word = { text: 'Northwind', page: 1, x: 40, y: 20, width: 60, height: 6 };
    const words = [
      { ...word, line: 0, opensDate: false },
      { ...word, text: '1,000.00', x: 300, line: 0, opensDate: false },
      { ...word, text: '1,087.50', x: 300, y: 40, line: 1, opensDate: false },
    ];
    const heading = (tag: TeachRegion['tag'], x0: number, x1: number) => ({
      tag,
      page: 1,
      x0,
      y0: 10,
      x1,
      y1: 50,
    });
    const regions = [
      heading('date', 30, 110),
      heading('description', 30, 110),
      heading('date', 30, 110),
      heading('closingBalance', 290, 370),
      heading('amount', 290, 370),
    ];
    expect(regionWarnings(regions, words)).toEqual([
      { kind: 'notColumn', tags: ['date', 'description', 'amount'] },
      { kind: 'notOneFigure', tags: ['closingBalance'] },
    ]);
    expect(regionWarnings(regions, words, true)).toEqual([
      { kind: 'notOneFigure', tags: ['closingBalance'] },
    ]);
  });

  it('finds old text under the visible one, not a word printed twice for bold', () => {
    const word = (text: string, x: number, y: number) => ({
      text,
      page: 1,
      x,
      y,
      width: 20,
      height: 8,
      line: y,
      opensDate: false,
    });
    // An edited row: "05 Mar … 300.00" printed over "05 Aug … 125.40".
    const edited = [
      word('05', 40, 100),
      word('05', 40, 100),
      word('Mar', 53, 100),
      word('Aug', 55, 100.4),
      word('ACME', 100, 100),
      word('ACME', 100, 100),
      word('300.00', 300, 100),
      word('125.40', 300, 100),
    ];
    const rows = (count: number) =>
      Array.from({ length: count }, (_, row) => edited.map(cell => ({ ...cell, y: cell.y + row * 15 })));
    // Two words under others per row: a few stacked words are not an edited file.
    expect(hasTextUnderText(rows(4).flat())).toBe(false);
    expect(hasTextUnderText(rows(5).flat())).toBe(true);
    // Bold drawn twice, a little apart; and words of one line side by side.
    const bold = [word('Northwind', 40, 20), word('Northwind', 40.4, 20.2)];
    const line = [word('05', 40, 120), word('Mar', 53, 120), word('ACME', 100, 120)];
    expect(hasTextUnderText([...bold, ...bold, ...bold, ...line])).toBe(false);
    // The next line down is not under this one.
    const lines = [0, 10, 20].map(y => word(`Row ${y}`, 40, y));
    expect(hasTextUnderText(lines)).toBe(false);
  });

  it('judges no column once the file has text under its text', () => {
    const words = [
      { text: 'ACME', page: 1, x: 40, y: 20, width: 20, height: 6, line: 0, opensDate: false },
    ];
    const off = { tag: 'date' as const, page: 1, x0: 30, y0: 10, x1: 80, y1: 30 };
    expect(regionWarning(off, words)).toBe('notColumn');
    expect(regionWarning(off, words, true)).toBeNull();
  });
});
