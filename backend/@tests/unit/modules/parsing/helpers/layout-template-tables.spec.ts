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

// Words no built-in heading knows, as a bank in a language of its own prints them.
const headerAt = (y: number) =>
  row(y, [
    ['When', 40],
    ['What', 120],
    ['Moved', 325],
  ]);
const header = headerAt(100);
const table = [
  header,
  row(120, [
    ['01-02-2025', 40],
    ['ACME', 120],
    ['12.50', 325],
  ]),
  row(140, [
    ['03-02-2025', 40],
    ['Member', 120],
    ['100.00', 320],
  ]),
];
const area = (tag: TeachRegion['tag'], x0: number, x1: number, y0 = 118, y1 = 150) => ({
  tag,
  page: 1,
  x0,
  y0,
  x1,
  y1,
});
const regions: TeachRegion[] = [
  area('date', 38, 100),
  area('description', 115, 280),
  area('amount', 315, 352),
];
const read = (rows: PdfTextRow[], marked = regions) =>
  readLayoutTable(rows, layoutReading(templateFromRegions(marked, rows))).transactions;
const amounts = (rows: PdfTextRow[], marked = regions) => read(rows, marked).map(t => t.amount);

describe('a taught layout beside the other tables of the statement', () => {
  it('reads no end-of-day balances under a "Daily Balance" heading as rows', () => {
    const daily = [
      row(200, [
        ['Daily', 40],
        ['Balance', 70],
      ]),
      row(220, [
        ['01-02-2025', 40],
        ['987.50', 130],
        ['03-02-2025', 220],
        ['887.50', 320],
      ]),
    ];
    expect(amounts([...table, ...daily])).toEqual([12.5, 100]);
  });

  it('reads no grid of dates and one figure, whatever its headings are called', () => {
    const grid = [
      row(220, [
        ['Dies', 40],
        ['Saldo', 130],
        ['Dies', 190],
        ['Saldo', 250],
        ['Dies', 290],
        ['Saldo', 325],
      ]),
      row(240, [
        ['01-02-2025', 40],
        ['987.50', 130],
        ['03-02-2025', 190],
        ['887.50', 320],
      ]),
    ];
    expect(amounts([...table, ...grid])).toEqual([12.5, 100]);
  });

  it('reads the table again when its header is printed after the balances', () => {
    const next = [
      row(200, [
        ['Daily', 40],
        ['Balance', 70],
      ]),
      row(220, [
        ['01-02-2025', 40],
        ['987.50', 320],
      ]),
      headerAt(260),
      row(280, [
        ['05-02-2025', 40],
        ['ACME', 120],
        ['7.25', 330],
      ]),
    ];
    expect(amounts([...table, ...next])).toEqual([12.5, 100, 7.25]);
  });

  it('reads nothing above the taught header: a summary there is no part of the table', () => {
    const summary = row(60, [
      ['01-02-2025', 40],
      ['Average', 120],
      ['555.00', 320],
    ]);
    expect(amounts([summary, ...table])).toEqual([12.5, 100]);
  });

  it('ends the marked table at another one known by its headings', () => {
    const sided = [
      row(100, [
        ['When', 40],
        ['What', 120],
        ['Out', 327],
        ['In', 402],
      ]),
      ...table.slice(1),
    ];
    const marked = [...regions.slice(0, 2), area('debit', 315, 350), area('credit', 380, 420)];
    // The cheques paid already stand in the table above, one by one.
    const cheques = [
      row(200, [
        ['Date', 40],
        ['Description', 120],
        ['Amount', 320],
      ]),
      row(220, [
        ['01-02-2025', 40],
        ['Cheque', 120],
        ['12.50', 325],
      ]),
    ];
    expect(read([...sided, ...cheques], marked).map(t => t.debit)).toEqual([12.5, 100]);
  });

  it('reads marked columns printed under no header, whatever a line of prose looks like', () => {
    const [, ...bare] = table;
    // Words of three built-in headings in one sentence of the terms.
    const prose = row(60, [
      ['Date', 40],
      ['your', 65],
      ['payment', 90],
      ['and', 130],
      ['credit', 150],
      ['balance', 190],
    ]);
    expect(amounts([prose, ...bare])).toEqual([12.5, 100]);
  });

  it('takes no balance line for the header: a header prints no sum', () => {
    const opening = row(110, [
      ['Opening', 40],
      ['Balance', 120],
      ['1,000.00', 312],
    ]);
    const template = templateFromRegions(regions, [table[0], opening, ...table.slice(1)]);
    expect(template.header?.map(place => place.phrase)).toEqual(['when', 'what', 'moved']);
  });

  it('keeps a grid under its title apart from it, as a grid still', () => {
    const grid = [
      row(210, [
        ['Dies', 36],
        ['Summa', 60],
      ]),
      row(219, [
        ['Dies', 40],
        ['Moved', 130],
        ['Dies', 190],
        ['Moved', 250],
        ['Dies', 290],
        ['Moved', 325],
      ]),
      row(240, [
        ['01-02-2025', 40],
        ['12.50', 130],
        ['03-02-2025', 190],
        ['100.00', 320],
      ]),
    ];
    expect(amounts([...table, ...grid])).toEqual([12.5, 100]);
  });
});

describe('Skip drawn over a whole table', () => {
  const loan = [
    row(200, [
      ['Loan', 40],
      ['7788', 65],
      ['movements', 90],
    ]),
    headerAt(215),
    row(230, [
      ['04-02-2025', 40],
      ['Insurance', 120],
      ['9.00', 330],
    ]),
    row(250, [
      ['05-02-2025', 40],
      ['ACME', 120],
      ['3.00', 330],
    ]),
  ];
  const skipped = [...regions, area('skip', 35, 360, 198, 262)];

  it('ends the reading at its title, though the same header stands under it', () => {
    expect(amounts([...table, ...loan], skipped)).toEqual([12.5, 100]);
  });

  it('drops no row of the marked table for words it shares with the skipped one', () => {
    const template = templateFromRegions(skipped, [...table, ...loan]);
    expect(template.skip).toEqual([]);
    const next = [
      headerAt(300),
      row(320, [
        ['06-02-2025', 40],
        ['ACME', 120],
        ['7.25', 330],
      ]),
    ];
    expect(amounts([...table, ...loan, ...next], skipped)).toEqual([12.5, 100, 7.25]);
  });

  it('reads the next page of a table printed under no header', () => {
    const [, ...bare] = table;
    const [title, , ...lines] = loan;
    const next = { ...row(120, [['06-02-2025', 40], ['ACME', 120], ['7.25', 330]], 2) };
    expect(amounts([...bare, title, ...lines, next], skipped)).toEqual([12.5, 100, 7.25]);
  });

  it('takes no row of the marked table for its title', () => {
    const template = templateFromRegions(skipped, [...table, ...loan]);
    const later = (y: number, words: Word[]) => row(y, words);
    // A description that wraps onto a line starting with the title's words.
    const wrapped = [
      ...table,
      later(150, [
        ['Loan', 120],
        ['movements', 145],
        ['to', 200],
        ['Member', 215],
      ]),
      later(170, [
        ['06-02-2025', 40],
        ['ACME', 120],
        ['7.25', 330],
      ]),
    ];
    const reading = layoutReading(template);
    expect(readLayoutTable(wrapped, reading).transactions.map(t => t.amount)).toEqual([
      12.5, 100, 7.25,
    ]);
    // A dated row whose words are the title, its sum on the line under it.
    const dated = [
      ...table,
      later(160, [
        ['06-02-2025', 40],
        ['Loan', 120],
        ['movements', 145],
      ]),
      later(170, [['30.00', 325]]),
      later(190, [
        ['07-02-2025', 40],
        ['ACME', 120],
        ['7.25', 330],
      ]),
    ];
    expect(readLayoutTable(dated, reading).transactions.map(t => t.amount)).toContain(7.25);
    // A row's text wrapping onto a line that is just the title, under the description.
    const same = [
      ...table,
      later(150, [
        ['Loan', 120],
        ['movements', 145],
      ]),
      later(170, [
        ['06-02-2025', 40],
        ['ACME', 120],
        ['40.00', 325],
      ]),
      later(190, [
        ['07-02-2025', 40],
        ['Member', 120],
        ['900.00', 320],
      ]),
    ];
    expect(readLayoutTable(same, reading).transactions.map(t => t.amount)).toEqual([
      12.5, 100, 40, 900,
    ]);
  });

  it('reads the marked table on the next page, though no header is printed there', () => {
    const next = row(120, [['06-02-2025', 40], ['ACME', 120], ['7.25', 330]], 2);
    expect(amounts([...table, ...loan, next], skipped)).toEqual([12.5, 100, 7.25]);
  });

  it('still drops single lines by their words', () => {
    const footer = row(130, [
      ['01-02-2025', 40],
      ['Carried', 120],
      ['12.50', 325],
    ]);
    const marked = [...regions, area('skip', 35, 360, 128, 139)];
    expect(amounts([table[0], table[1], footer, table[2]], marked)).toEqual([12.5, 100]);
  });
});

describe('a payment that never went through', () => {
  it('is no row when the Status column says so', () => {
    const orders = [
      row(100, [
        ['Date', 40],
        ['Description', 120],
        ['Amount', 320],
        ['Status', 400],
      ]),
      ...[
        ['01-02-2025', '12.50', 'Completed'],
        ['02-02-2025', '14.30', 'Canceled'],
        ['03-02-2025', '100.00', 'Completed'],
      ].map(([date, sum, status], index) =>
        row(120 + index * 20, [
          [date, 40],
          // The word in a payment's own text says nothing of it.
          [index === 0 ? 'Canceled' : 'ACME', 120],
          [sum, 325],
          [status, 400],
        ]),
      ),
    ];
    expect(readLayoutTable(orders).transactions.map(t => t.amount)).toEqual([12.5, 100]);
  });

  it('leaves the rows beside it, however close they are set', () => {
    const close = (y: number, date: string, text: string, sum: string, status: string) =>
      row(y, [
        [date, 40],
        [text, 120],
        [sum, 325],
        [status, 400],
      ]);
    const orders = [
      row(100, [
        ['Date', 40],
        ['Description', 120],
        ['Amount', 320],
        ['Status', 400],
      ]),
      close(120, '01-02-2025', 'ACME', '12.50', 'Completed'),
      close(127, '02-02-2025', 'Northwind', '14.30', 'Cancelled'),
      close(134, '03-02-2025', 'Salary', '100.00', 'Completed'),
    ];
    expect(readLayoutTable(orders).transactions.map(t => t.amount)).toEqual([12.5, 100]);
    // A cancelled row's wrapped text goes with it, not onto the row above.
    const wrapped = [
      orders[0],
      close(120, '01-02-2025', 'ACME', '12.50', 'Completed'),
      close(140, '02-02-2025', 'Northwind', '14.30', 'Cancelled'),
      row(149, [['Market', 120]]),
      close(170, '03-02-2025', 'Salary', '100.00', 'Completed'),
    ];
    expect(readLayoutTable(wrapped).transactions.map(t => [t.description, t.amount])).toEqual([
      ['ACME', 12.5],
      ['Salary', 100],
    ]);
  });
});
