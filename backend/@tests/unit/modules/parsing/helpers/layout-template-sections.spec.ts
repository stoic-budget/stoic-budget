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
const area = (tag: TeachRegion['tag'], x0: number, x1: number, y0: number, y1: number) => ({
  tag,
  page: 1,
  x0,
  y0,
  x1,
  y1,
});

const headerAt = (y: number, page = 1) =>
  row(
    y,
    [
      ['Dies', 40],
      ['Textus', 120],
      ['Summa', 317],
    ],
    page,
  );
const payment = (y: number, date: string, text: string, sum: string, page = 1) =>
  row(
    y,
    [
      [date, 40],
      [text, 120],
      [sum, 342 - sum.length * 5],
    ],
    page,
  );

// Money in and money out are two tables with one unsigned column in the same
// place; only the titles over them, in no language the reader knows, tell the sides.
const inTable = [
  row(80, [['Accepta', 40]]),
  headerAt(100),
  payment(120, '01-02-2025', 'Member', '100.00'),
  payment(140, '03-02-2025', 'Member', '20.00'),
];
const outTable = [
  row(200, [['Expensa', 40]]),
  headerAt(220),
  payment(240, '02-02-2025', 'ACME', '12.50'),
  payment(260, '04-02-2025', 'ACME', '7.00'),
];
const rows = [...inTable, ...outTable];
const regions: TeachRegion[] = [
  area('date', 38, 100, 118, 150),
  area('description', 115, 280, 118, 150),
  area('credit', 305, 345, 118, 150),
  area('debit', 305, 345, 238, 270),
];
const read = (lines: PdfTextRow[], marked = regions) =>
  readLayoutTable(lines, layoutReading(templateFromRegions(marked, rows))).transactions.map(t => [
    t.debit,
    t.credit,
  ]);

describe('money in and money out marked in two tables of one shape', () => {
  it('learns the title over each and signs the rows under it', () => {
    const template = templateFromRegions(regions, rows);
    expect(template.sections).toEqual([
      { title: 'accepta', sign: 'credit', x0: 40 },
      { title: 'expensa', sign: 'debit', x0: 40 },
    ]);
    expect(template.columns.map(column => column.role)).toContain('amount');
    expect(read(rows)).toEqual([
      [undefined, 100],
      [undefined, 20],
      [12.5, undefined],
      [7, undefined],
    ]);
  });

  it('keeps the side past a subtotal and on the next page', () => {
    const next = [
      row(280, [
        ['Subtotal', 120],
        ['19.50', 317],
      ]),
      payment(300, '05-02-2025', 'ACME', '3.00'),
      row(80, [['Expensa', 40], ['(continued)', 80]], 2),
      headerAt(100, 2),
      payment(120, '06-02-2025', 'ACME', '4.00', 2),
    ];
    expect(read([...rows, ...next]).slice(4)).toEqual([
      [3, undefined],
      [4, undefined],
    ]);
  });

  it('reads the tables in either order next month', () => {
    const moved = (lines: PdfTextRow[], by: number) =>
      lines.map(line => ({
        ...line,
        y: line.y + by,
        items: line.items.map(item => ({ ...item, y: item.y + by })),
      }));
    expect(read([...moved(outTable, -120), ...moved(inTable, 120)])).toEqual([
      [12.5, undefined],
      [7, undefined],
      [undefined, 100],
      [undefined, 20],
    ]);
  });

  it('takes no line of a row\'s text for a title', () => {
    // The text of a payment wraps above its date: no table starts there.
    const wrapped = [
      headerAt(100),
      row(114, [['Accepta', 120]]),
      payment(120, '01-02-2025', 'Member', '100.00'),
      row(134, [['Expensa', 120]]),
      payment(140, '03-02-2025', 'ACME', '-20.00'),
    ];
    const marked = [
      ...regions.slice(0, 2),
      area('credit', 305, 345, 118, 129),
      area('debit', 305, 345, 138, 150),
    ];
    expect(templateFromRegions(marked, wrapped).sections).toBeUndefined();
  });

  it('finds the title past a sum a skewed scan prints above its row', () => {
    const skewed = rows.flatMap(line =>
      line.y === 240 ? [row(234, [['12.50', 317]]), row(240, [['02-02-2025', 40], ['ACME', 120]])] : [line],
    );
    expect(templateFromRegions(regions, skewed).sections).toHaveLength(2);
  });

  it('learns nothing of the kind from two columns side by side, or without two titles', () => {
    const beside = regions.map(region =>
      region.tag === 'debit' ? area('debit', 250, 300, 118, 150) : region,
    );
    expect(templateFromRegions(beside, rows).sections).toBeUndefined();
    const untitled = rows.filter(line => line.text !== 'Expensa');
    expect(templateFromRegions(regions, untitled).sections).toBeUndefined();
  });

  it('learns a title that prints its table\'s total, and one of three words', () => {
    const totalled = rows.map(line =>
      line.text === 'Expensa' ? row(200, [['Expensa', 40], ['19.50', 317]]) : line,
    );
    expect(templateFromRegions(regions, totalled).sections).toEqual([
      { title: 'accepta', sign: 'credit', x0: 40 },
      { title: 'expensa', sign: 'debit', x0: 40 },
    ]);
    const long = rows.map(line =>
      line.text === 'Accepta'
        ? row(80, [['Pecunia', 40], ['accepta', 80], ['hic', 120]])
        : line,
    );
    expect(templateFromRegions(regions, long).sections?.map(section => section.title)).toEqual([
      'pecunia accepta hic',
      'expensa',
    ]);
  });

  it('keeps the side when a row\'s wrapped text reads like a title', () => {
    const wrapped = [
      ...outTable,
      row(268, [['Accepta', 120]]),
      payment(280, '05-02-2025', 'ACME', '3.00'),
    ];
    expect(read(wrapped).slice(-1)).toEqual([[3, undefined]]);
  });

  it('keeps money out and money in as marked when no titles tell the tables apart', () => {
    const untitled = rows.filter(line => !['Expensa', 'Accepta'].includes(line.text));
    const template = templateFromRegions(regions, untitled);
    expect(template.sections).toBeUndefined();
    expect(template.columns.map(column => column.role)).toEqual(
      expect.arrayContaining(['debit', 'credit']),
    );
  });

});
