import type { PdfTextRow } from '@/common/utils/pdf-parser.util';
import {
  layoutReading,
  type TeachRegion,
  templateFromRegions,
} from '@/modules/parsing/helpers/layout-template.helper';
import { readLayoutTable } from '@/modules/parsing/helpers/pdf-layout-table.helper';

/** A word is [text, x]; width is 5pt per character, height 8pt. */
type Word = [string, number];

const row = (y: number, words: Word[], page = 1): PdfTextRow => ({
  page,
  y,
  text: words.map(([text]) => text).join(' '),
  items: words.map(([text, x]) => ({ text, x, y, width: text.length * 5, height: 8, page })),
});
const area = (tag: TeachRegion['tag'], x0: number, x1: number, y0 = 118, y1 = 150) => ({
  tag,
  page: 1,
  x0,
  y0,
  x1,
  y1,
});
const read = (rows: PdfTextRow[], marked: TeachRegion[]) =>
  readLayoutTable(rows, layoutReading(templateFromRegions(marked, rows))).transactions;
const money = (rows: PdfTextRow[], marked: TeachRegion[]) =>
  read(rows, marked).map(t => [t.debit, t.credit, t.balance]);

/** Figures end at 342 (out), 412 (in) and 500 (left). */
const rows = [
  row(120, [
    ['01-02-2025', 40],
    ['ACME', 120],
    ['12.50', 317],
    ['987.50', 470],
  ]),
  row(140, [
    ['03-02-2025', 40],
    ['Member', 120],
    ['100.00', 382],
    ['1,087.50', 460],
  ]),
];
const regions: TeachRegion[] = [
  area('date', 38, 100),
  area('description', 115, 280),
  area('debit', 295, 350),
  area('credit', 370, 420),
  area('balance', 450, 505),
];

const header = (y: number) =>
  row(y, [
    ['When', 40],
    ['What', 120],
    ['Out', 327],
    ['In', 402],
    ['Left', 480],
  ]);

describe('marked columns against the headings over them', () => {
  it('tells money out from money in when both headings end in the same word', () => {
    // "Money" over "out" and "in" is the line the taught words come from.
    const header = row(100, [
      ['Date', 40],
      ['Details', 120],
      ['Money', 317],
      ['Money', 387],
      ['Balance', 465],
    ]);
    expect(money([header, ...rows], regions)).toEqual([
      [12.5, undefined, 987.5],
      [undefined, 100, 1087.5],
    ]);
  });

  it('keeps a marked column whose heading no known word names, beside one that is known', () => {
    // "Credit" set left of its figures is the nearest known heading to both columns.
    const header = row(100, [
      ['Date', 40],
      ['Details', 120],
      ['Uit', 290],
      ['Credit', 350],
      ['Balance', 440],
    ]);
    expect(money([header, ...rows], regions)).toEqual([
      [12.5, undefined, 987.5],
      [undefined, 100, 1087.5],
    ]);
  });

  it('moves the marked columns with a header printed further left on the next page', () => {
    const header = row(100, [
      ['When', 40],
      ['What', 120],
      ['Out', 327],
      ['In', 402],
      ['Left', 480],
    ]);
    const left = [header, ...rows].map(line => ({
      ...line,
      page: 2,
      items: line.items.map(item => ({ ...item, page: 2, x: item.x - 35 })),
    }));
    expect(money([header, ...rows, ...left], regions)).toEqual([
      [12.5, undefined, 987.5],
      [undefined, 100, 1087.5],
      [12.5, undefined, 987.5],
      [undefined, 100, 1087.5],
    ]);
  });

  it('reads a date printed right of the text, under a header', () => {
    const dated = [
      row(100, [
        ['What', 40],
        ['Out', 200],
        ['When', 300],
      ]),
      row(120, [
        ['ACME', 40],
        ['12.50', 190],
        ['AUG06', 300],
      ]),
      row(140, [
        ['Member', 40],
        ['7.00', 195],
        ['AUG07', 300],
      ]),
    ];
    const marked = [area('description', 38, 150), area('debit', 185, 220), area('date', 298, 330)];
    expect(read(dated, marked).map(t => [t.dateText, t.description, t.debit])).toEqual([
      ['AUG06', 'ACME', 12.5],
      ['AUG07', 'Member', 7],
    ]);
  });

  it('keeps a money column that is blank on every dated line', () => {
    // The date is printed once a day, over a payment in; the payments out follow without one.
    const daily = [
      row(100, [
        ['When', 40],
        ['What', 120],
        ['Out', 327],
        ['In', 402],
      ]),
      row(120, [
        ['01-02-2025', 40],
        ['Member', 120],
        ['100.00', 382],
      ]),
      row(130, [
        ['ACME', 120],
        ['12.50', 317],
      ]),
      row(150, [
        ['03-02-2025', 40],
        ['Member', 120],
        ['20.00', 387],
      ]),
      row(160, [
        ['ACME', 120],
        ['7.00', 322],
      ]),
    ];
    const marked = regions
      .filter(region => region.tag !== 'balance')
      .map(region => ({ ...region, y1: 170 }));
    expect(templateFromRegions(marked, daily).columns.map(column => column.role)).toEqual([
      'date',
      'description',
      'debit',
      'credit',
    ]);
    expect(read(daily, marked).map(t => [t.dateText, t.debit, t.credit])).toEqual([
      ['01-02-2025', undefined, 100],
      ['01-02-2025', 12.5, undefined],
      ['03-02-2025', undefined, 20],
      ['03-02-2025', 7, undefined],
    ]);
  });

  it('keeps a column marked only on a row printed without its date', () => {
    // The day's second payment: the date stands on the row above.
    const daily = [
      header(100),
      rows[0],
      row(132, [
        ['Member', 120],
        ['100.00', 382],
        ['1,087.50', 460],
      ]),
      row(160, [
        ['Total', 120],
        ['112.50', 382],
      ]),
    ];
    const marked = regions.map(region =>
      region.tag === 'credit'
        ? area('credit', 370, 420, 130, 141)
        : { ...region, y0: 118, y1: 129 },
    );
    expect(money(daily, marked)).toEqual([
      [12.5, undefined, 987.5],
      [undefined, 100, 1087.5],
    ]);
    // A total is no row, dated or not: marked there, the column teaches nothing.
    const onTotal = marked.map(region =>
      region.tag === 'credit' ? area('credit', 370, 420, 158, 169) : region,
    );
    expect(templateFromRegions(onTotal, daily).columns.map(column => column.role)).not.toContain(
      'credit',
    );
  });

  it('takes money out and money in marked over one column for one signed column', () => {
    const signed = [
      row(100, [
        ['When', 40],
        ['What', 120],
        ['Moved', 317],
      ]),
      row(120, [
        ['01-02-2025', 40],
        ['ACME', 120],
        ['-12.50', 312],
      ]),
      row(140, [
        ['03-02-2025', 40],
        ['Member', 120],
        ['100.00', 312],
      ]),
      row(160, [
        ['04-02-2025', 40],
        ['ACME', 120],
        ['-7.00', 317],
      ]),
    ];
    const marked = [
      ...regions.slice(0, 2),
      area('debit', 305, 345, 118, 170),
      area('credit', 305, 345, 138, 150),
    ];
    expect(read(signed, marked).map(t => t.amount)).toEqual([-12.5, 100, -7]);
  });

  it('reads rows numbered left of the marked date', () => {
    const numbered = [
      row(100, [
        ['Ref', 10],
        ['When', 60],
        ['What', 140],
        ['Moved', 320],
      ]),
      row(120, [
        ['S1001', 10],
        ['01-02-2025', 60],
        ['ACME', 140],
        ['12.50', 320],
      ]),
      row(140, [
        ['S1002', 10],
        ['03-02-2025', 60],
        ['Member', 140],
        ['7.00', 325],
      ]),
    ];
    const marked = [area('date', 58, 115), area('description', 135, 280), area('amount', 315, 350)];
    expect(read(numbered, marked).map(t => [t.dateText, t.description, t.amount])).toEqual([
      ['01-02-2025', 'ACME', 12.5],
      ['03-02-2025', 'Member', 7],
    ]);
  });

  it('reads whole amounts in a column whose marked figures print no cents', () => {
    const whole = [
      row(100, [
        ['When', 40],
        ['What', 120],
        ['Out', 327],
        ['Left', 480],
      ]),
      row(120, [
        ['01-02-2025', 40],
        ['ACME', 120],
        ['4417', 150],
        ['-120', 322],
        ['987.50', 470],
      ]),
      row(140, [
        ['03-02-2025', 40],
        ['Member', 120],
        ['-5000', 317],
        ['87.50', 475],
      ]),
    ];
    const marked = regions.filter(region => region.tag !== 'credit');
    expect(read(whole, marked).map(t => [t.description, t.debit, t.balance])).toEqual([
      ['ACME 4417', 120, 987.5],
      ['Member', 5000, 87.5],
    ]);
    // A check's number caught in the area makes no column of whole sums.
    const stray = row(160, [
      ['04-02-2025', 40],
      ['ACME', 120],
      ['8753', 322],
    ]);
    const cheque = templateFromRegions(
      regions.map(region => ({ ...region, y1: 170 })),
      [...rows, stray],
    );
    expect(cheque.columns.some(column => column.whole)).toBe(false);
    // Marked where every figure has its cents, a whole one stays a code.
    const [, cents] = rows;
    const coded = row(160, [
      ['05-02-2025', 40],
      ['ACME', 120],
      ['4417', 322],
    ]);
    expect(read([rows[0], cents, coded], regions)).toHaveLength(2);
  });

  it('reads the dates of a Date area drawn wide, up to the text', () => {
    const wide = [
      row(100, [
        ['When', 58],
        ['What', 120],
        ['Moved', 325],
      ]),
      row(120, [
        ['01-02-2025', 58],
        ['ACME', 120],
        ['-12.50', 317],
      ]),
      row(140, [
        ['03-02-2025', 58],
        ['Member', 120],
        ['100.00', 317],
      ]),
    ];
    const marked = [area('date', 5, 100), area('description', 101, 280), area('amount', 312, 360)];
    expect(read(wide, marked).map(t => [t.dateText, t.amount])).toEqual([
      ['01-02-2025', -12.5],
      ['03-02-2025', 100],
    ]);
  });

  it('reads three decimals as decimals, not as a whole sum a thousand times too big', () => {
    const mills = [
      row(100, [
        ['When', 40],
        ['What', 120],
        ['Moved', 325],
      ]),
      row(120, [
        ['01-02-2025', 40],
        ['ACME', 120],
        ['-12.500', 317],
      ]),
      row(140, [
        ['03-02-2025', 40],
        ['Member', 120],
        ['100.250', 317],
      ]),
    ];
    const marked = [area('date', 38, 100), area('description', 115, 280), area('amount', 312, 360)];
    expect(templateFromRegions(marked, mills).columns.some(column => column.whole)).toBe(false);
    expect(read(mills, marked).some(t => Math.abs(t.amount ?? 0) > 1000)).toBe(false);
  });

  it('keeps a column whole when most of its figures print no cents', () => {
    const lines = [
      row(100, [
        ['When', 40],
        ['What', 120],
        ['Moved', 325],
      ]),
      ...['120', '75', '3000', '48'].map((figure, at) =>
        row(120 + at * 20, [
          [`0${at + 1}-02-2025`, 40],
          ['ACME', 120],
          [figure, 322],
        ]),
      ),
      // Totals under the table, caught in the area, print their cents.
      row(220, [['3243,00', 317]]),
      row(240, [['12,50', 322]]),
    ];
    const marked = [area('date', 38, 100), area('description', 115, 280), area('amount', 312, 360)];
    const marks = marked.map(region => ({ ...region, y1: 250 }));
    expect(templateFromRegions(marks, lines).columns.find(c => c.role === 'amount')?.whole).toBe(
      true,
    );
  });

  it('reads whole sums printed with a thousands mark, beside smaller ones without it', () => {
    const lines = [
      row(100, [
        ['When', 40],
        ['What', 120],
        ['Moved', 325],
      ]),
      ...['1,200', '3,480', '980'].map((figure, at) =>
        row(120 + at * 20, [
          [`0${at + 1}-02-2025`, 40],
          ['ACME', 120],
          [figure, 322],
        ]),
      ),
    ];
    const marked = [area('date', 38, 100), area('description', 115, 280), area('amount', 312, 360)];
    const marks = marked.map(region => ({ ...region, y1: 170 }));
    expect(read(lines, marks).map(t => Math.abs(t.amount ?? 0))).toEqual([1200, 3480, 980]);
  });

  it('takes no figure of an unmarked column for the marked one beside it', () => {
    // A fee stands 25pt right of the amount: near enough to pass for it.
    const fees = [
      row(100, [
        ['When', 40],
        ['What', 120],
        ['Moved', 320],
        ['Cost', 352],
      ]),
      row(120, [
        ['01-02-2025', 40],
        ['ACME', 120],
        ['12.50', 317],
        ['0.00', 352],
      ]),
      row(140, [
        ['03-02-2025', 40],
        ['Member', 120],
        ['100.00', 312],
        ['0.00', 352],
      ]),
    ];
    const marked = [area('date', 38, 100), area('description', 115, 280), area('amount', 305, 345)];
    expect(read(fees, marked).map(t => [t.description, t.amount])).toEqual([
      ['ACME', 12.5],
      ['Member', 100],
    ]);
  });

  it('reads the taught header on the lower of two header lines', () => {
    const header = [
      row(90, [
        ['Transaction', 40],
        ['What', 120],
        ['Sum', 330],
        ['Net', 480],
      ]),
      row(100, [
        ['Date', 40],
        ['Amount', 465],
      ]),
    ];
    const marked = regions
      .filter(region => region.tag !== 'credit')
      .map(region => (region.tag === 'debit' ? { ...region, tag: 'amount' as const } : region));
    expect(
      read([...header, rows[0]], marked).map(t => [t.description, t.amount, t.balance]),
    ).toEqual([['ACME', 12.5, 987.5]]);
  });

  it('takes a date wrapped onto a line of the text for no date of a row', () => {
    // The next page prints a shade further left: the text starts just before its marked edge.
    const wrapped = [
      header(100),
      rows[0],
      rows[1],
      row(160, [
        ['04-02-2025', 40],
        ['Card', 120],
        ['on', 145],
        ['30.00', 317],
        ['1,057.50', 460],
      ]),
      row(172, [
        ['03-02-2025', 112],
        ['1,057.50', 460],
      ]),
      row(184, [
        ['ACME', 120],
        ['7.50', 322],
        ['1,050.00', 460],
      ]),
    ];
    expect(read(wrapped, regions).map(t => [t.dateText, t.debit, t.credit])).toEqual([
      ['01-02-2025', 12.5, undefined],
      ['03-02-2025', undefined, 100],
      ['04-02-2025', 30, undefined],
      ['04-02-2025', 7.5, undefined],
    ]);
  });

  it('takes a money column marked on a later page for no unmarked one', () => {
    const first = [
      header(100),
      row(120, [
        ['01-02-2025', 40],
        ['ACME', 120],
        ['12.50', 317],
      ]),
      row(140, [
        ['03-02-2025', 40],
        ['ACME', 120],
        ['7.50', 322],
      ]),
      row(160, [
        ['04-02-2025', 40],
        ['Member', 120],
        ['20.00', 387],
      ]),
    ];
    const marked = [
      area('date', 38, 100, 118, 170),
      area('description', 115, 280, 118, 170),
      area('credit', 370, 420, 118, 170),
      // The later page prints its money out further left than the first one does.
      { ...area('debit', 270, 312), page: 2 },
    ];
    const next = first.map(line => ({
      ...line,
      page: 2,
      items: line.items.map(item => ({ ...item, page: 2 })),
    }));
    expect(
      templateFromRegions(marked, [...first, ...next]).columns.map(column => column.role),
    ).not.toContain('fee');
  });
});
