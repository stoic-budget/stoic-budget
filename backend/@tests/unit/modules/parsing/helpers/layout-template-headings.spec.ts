import type { PdfTextRow } from '@/common/utils/pdf-parser.util';
import {
  layoutReading,
  type TeachRegion,
  templateFits,
  templateFromRegions,
} from '@/modules/parsing/helpers/layout-template.helper';
import { readLayoutTable } from '@/modules/parsing/helpers/pdf-layout-table.helper';

/** A word is [text, x, width]; 9pt type, as an invented statement prints it. */
type Word = [string, number, number];

const row = (y: number, words: Word[]): PdfTextRow => ({
  page: 1,
  y,
  text: words.map(([text]) => text).join(' '),
  items: words.map(([text, x, width]) => ({ text, x, y, width, height: 9, page: 1 })),
});

/** Columns set close together, as Barclays prints them, under headings no phrase knows. */
const HEADER_WORDS: Word[] = [
  ['When', 40, 24],
  ['Details', 72, 32],
  ['Gone', 270, 24],
  ['out', 297, 14],
  ['Come', 319, 26],
  ['in', 348, 8],
  ['Left', 400, 20],
];
const header = row(160, HEADER_WORDS);
const start = row(178, [
  ['1', 40, 5],
  ['Sep', 47, 16],
  ['Start', 72, 19],
  ['balance', 94, 31],
  ['1,000.00', 385, 35],
]);
const first = row(195, [
  ['2', 40, 5],
  ['Sep', 47, 16],
  ['Card', 72, 19],
  ['Payment', 94, 35],
  ['12.50', 292, 22],
]);
const wrapped = row(206, [
  ['Monthly', 72, 31],
  ['plan', 106, 17],
]);
const second = row(223, [
  ['Member', 72, 34],
  ['One', 108, 16],
  ['100.00', 332, 27],
  ['1,087.50', 385, 35],
]);
const third = row(240, [
  ['3', 40, 5],
  ['Sep', 47, 16],
  ['Charge', 72, 30],
  ['5.00', 296, 18],
]);
const rows = [header, start, first, wrapped, second, third];

/** Areas drawn by hand: each runs into the next, and its neighbour's heading. */
const areas = (y0: number): TeachRegion[] => [
  { tag: 'date', page: 1, x0: 33, x1: 89, y0, y1: 260 },
  { tag: 'description', page: 1, x0: 72, x1: 252, y0, y1: 260 },
  { tag: 'debit', page: 1, x0: 245, x1: 314, y0, y1: 260 },
  { tag: 'credit', page: 1, x0: 303, x1: 359, y0, y1: 260 },
];

const HEADINGS = [
  { phrase: 'when', role: 'date' },
  { phrase: 'details', role: 'description' },
  { phrase: 'gone out', role: 'debit' },
  { phrase: 'come in', role: 'credit' },
];

const read = (regions: TeachRegion[]) =>
  readLayoutTable(rows, layoutReading(templateFromRegions(regions, rows))).transactions.map(t => [
    t.dateText,
    t.debit,
    t.credit,
  ]);

describe('layout-template headings', () => {
  it('gives each heading to one column, however the areas overlap', () => {
    expect(templateFromRegions(areas(190), rows).headings).toEqual(HEADINGS);
    expect(read(areas(190))).toEqual([
      ['2 Sep', 12.5, undefined],
      ['2 Sep', undefined, 100],
      ['3 Sep', 5, undefined],
    ]);
  });

  it('keeps the two headings apart when the debit area stops inside its own', () => {
    const narrow = areas(190).map(area => (area.tag === 'debit' ? { ...area, x1: 306 } : area));
    expect(templateFromRegions(narrow, rows).headings).toEqual(HEADINGS);
  });

  it('never takes a row for the header when the columns are marked twice', () => {
    const again = areas(190).map(area => ({ ...area, y0: 200 }));
    const template = templateFromRegions([...areas(190), ...again], rows);
    expect(template.headings).toEqual(HEADINGS);
    expect(templateFits(template, header.text)).toBe(true);
  });

  it('never takes a row for the header when the areas start at a later row', () => {
    expect(templateFromRegions(areas(215), rows).headings).toEqual(HEADINGS);
  });

  it('keeps a heading of a column nobody marked out of its neighbour', () => {
    const wide = areas(190).map(area => (area.tag === 'credit' ? { ...area, x1: 405 } : area));
    expect(templateFromRegions(wide, rows).headings).toEqual(HEADINGS);
  });

  it('keeps the words of the rows out of how the statement prints', () => {
    const header2 = row(150, [['Sum', 290, 18]]);
    const template = templateFromRegions(areas(150), [header2, ...rows]);
    expect(template.print?.dateShape).toBe('# Sep');
    expect(template.print?.amounts?.marks).toEqual([]);
  });

  it('counts a page whose days have two digits', () => {
    const next = [header, first].map(line => ({
      ...line,
      page: 2,
      items: line.items.map(item => ({ ...item, text: item.text === '2' ? '12' : item.text, page: 2 })),
    }));
    next[1].text = next[1].text.replace(/^2 /, '12 ');
    expect(templateFromRegions(areas(190), [...rows, ...next]).print?.pages).toBe(2);
  });

  const phrases = (regions: TeachRegion[], lines: PdfTextRow[]) =>
    Object.fromEntries(
      templateFromRegions(regions, lines).headings.map(h => [h.role, h.phrase]),
    );

  it('keeps the headings of a header line that holds a digit', () => {
    const fee = row(160, [...HEADER_WORDS, ['Fee1', 355, 20]]);
    expect(phrases(areas(190), [fee, ...rows.slice(1)]).debit).toBe('gone out');
  });

  it('never takes a line with a bare number over a column for the header', () => {
    const used = row(185, [
      ['On', 72, 12],
      ['01', 86, 10],
      ['Sep', 130, 16],
      ['x', 300, 5],
    ]);
    expect(templateFromRegions(areas(190), [header, used, ...rows.slice(2)]).headings).toEqual(
      HEADINGS,
    );
  });

  it('never takes a line that prints a date after its label for the header', () => {
    const due = row(170, [
      ['Payment', 40, 30],
      ['Due', 72, 15],
      ['Date:', 90, 20],
      ['30SEP2026', 115, 45],
    ]);
    expect(templateFromRegions(areas(190), [header, due, ...rows.slice(1)]).headings).toEqual(
      HEADINGS,
    );
  });

  it('never takes a row printing a sum for the header', () => {
    const carried = row(185, [
      ['Carried', 72, 30],
      ['forward', 106, 30],
      ['Total', 270, 24],
      ['1,000.00', 385, 35],
    ]);
    expect(
      templateFromRegions(areas(190), [header, carried, ...rows.slice(2)]).headings,
    ).toEqual(HEADINGS);
  });

  it('takes no line of the table into a header area drawn too far down', () => {
    const tall: TeachRegion = { tag: 'header', page: 1, x0: 30, y0: 155, x1: 420, y1: 212 };
    expect(templateFromRegions([...areas(190), tall], rows).headings).toEqual(HEADINGS);
  });

  it('keeps two columns set close apart, though the words also head a signed one', () => {
    const sides = row(160, [
      ['When', 40, 24],
      ['Details', 72, 32],
      ['Deposits', 264, 34],
      ['Withdrawals', 302, 50],
    ]);
    const found = phrases(areas(190), [sides, ...rows.slice(1)]);
    expect([found.debit, found.credit]).toEqual(['deposits', 'withdrawals']);
  });

  it('gives a short heading inside two areas to the one it is flush with', () => {
    const short = row(160, [['Kiedy', 40, 24], ['Co', 72, 12], ['Gone', 270, 24]]);
    expect(phrases(areas(190), [short, ...rows.slice(1)])).toMatchObject({
      date: 'kiedy',
      description: 'co',
    });
  });

  it('takes a heading printed beside its figures', () => {
    const aside = row(160, [
      ['When', 40, 24],
      ['Details', 72, 32],
      ['Gone', 264, 24],
      ['Come', 319, 26],
    ]);
    const figures = areas(190).map(area => (area.tag === 'debit' ? { ...area, x0: 286 } : area));
    expect(phrases(figures, [aside, ...rows.slice(1)]).debit).toBe('gone');
  });
});
