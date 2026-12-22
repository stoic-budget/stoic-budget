import type { Mock } from 'vitest';
import {
  extractTablesFromPdf,
  extractTextAndLayoutFromPdf,
  extractTextFromPdf,
  type PdfTextRow,
} from '@/common/utils/pdf-parser.util';
import {
  type TeachRegion,
  templateFromRegions,
} from '@/modules/parsing/helpers/layout-template.helper';
import { TaughtPdfParser } from '@/modules/parsing/parsers/taught-pdf.parser';

vi.mock('@/common/utils/pdf-parser.util', () => ({
  extractTextFromPdf: vi.fn(),
  extractTablesFromPdf: vi.fn(),
  extractTextAndLayoutFromPdf: vi.fn(),
}));

const line = (y: number, words: [string, number][]): PdfTextRow => ({
  page: 1,
  y,
  text: words.map(([word]) => word).join(' '),
  items: words.map(([word, x]) => ({
    text: word,
    x,
    y,
    width: word.length * 5,
    height: 8,
    page: 1,
  })),
});
const area = (tag: TeachRegion['tag'], x0: number, x1: number) => ({
  tag,
  page: 1,
  x0,
  y0: 118,
  x1,
  y1: 150,
});

const rows = [
  line(100, [
    ['Date', 40],
    ['Details', 120],
    ['Amount', 317],
  ]),
  line(120, [
    ['01/02/2025', 40],
    ['ACME', 120],
    ['-12.50', 317],
  ]),
  line(140, [
    ['13/02/2025', 40],
    ['Member', 120],
    ['100.00', 317],
  ]),
];
const template = templateFromRegions(
  [area('date', 38, 100), area('description', 115, 280), area('amount', 312, 350)],
  rows,
);

/** What the ruled-table reader made of the same page: one row, and a wrong one. */
const ruled = [
  ['Дата', 'Дебет', 'Кредит', 'Назначение'],
  ['01.02.2025', '', '90,00', 'ACME'],
];

describe('TaughtPdfParser', () => {
  it('keeps the taught reading when a ruled-table one happens to reach the closing balance', async () => {
    // The page's own balances are off by a fee: only the ruled row's 90.00 joins them.
    const text = 'Opening balance 0.00\nClosing balance 90.00';
    (extractTextFromPdf as Mock).mockResolvedValue(text);
    (extractTablesFromPdf as Mock).mockResolvedValue({
      rowSets: [ruled],
    });
    (extractTextAndLayoutFromPdf as Mock).mockResolvedValue({ text, rows });

    const parsed = await new TaughtPdfParser(template).parse('/tmp/mock.pdf');

    expect(parsed.transactions.map(t => [t.debit, t.credit])).toEqual([
      [12.5, undefined],
      [undefined, 100],
    ]);
  });

  it('still takes the ruled table when the taught columns read nothing', async () => {
    (extractTextFromPdf as Mock).mockResolvedValue('');
    (extractTablesFromPdf as Mock).mockResolvedValue({ rowSets: [ruled] });
    (extractTextAndLayoutFromPdf as Mock).mockResolvedValue({ text: '', rows: [] });

    const parsed = await new TaughtPdfParser(template).parse('/tmp/mock.pdf');

    expect(parsed.transactions).toHaveLength(1);
  });

  it('knows a statement of another layout by the header it does not print', async () => {
    const parsing = async (lines: PdfTextRow[], text: string, taught = template) => {
      (extractTextFromPdf as Mock).mockResolvedValue(text);
      (extractTablesFromPdf as Mock).mockResolvedValue({ rowSets: [] });
      (extractTextAndLayoutFromPdf as Mock).mockResolvedValue({ text, rows: lines });
      const parser = new TaughtPdfParser(taught);
      await parser.parse('/tmp/mock.pdf');
      return parser;
    };
    expect((await parsing(rows, '')).isForeign).toBe(false);
    // The same headings in other places, as another bank prints them.
    const foreign = [
      line(100, [
        ['Date', 40],
        ['Amount', 120],
        ['Details', 250],
      ]),
      ...rows.slice(1),
    ];
    expect((await parsing(foreign, 'Date Amount Details')).isForeign).toBe(true);

    // Taught without a header, only its figures adding up can vouch for the layout.
    const bare = templateFromRegions(
      [area('date', 38, 100), area('description', 115, 280), area('amount', 312, 350)],
      rows.slice(1),
    );
    expect((await parsing(rows.slice(1), '', bare)).isForeign).toBe(true);
    const text = 'Opening balance 10.00\nClosing balance 97.50';
    expect((await parsing(rows.slice(1), text, bare)).isForeign).toBe(false);
    // One saved before headers were kept is tried as it always was.
    const { header: _header, ...old } = template;
    expect((await parsing(foreign, '', old)).isForeign).toBe(false);
  });

  it('knows its own layout by a header printed on two lines and marked as such', async () => {
    const twoLines = [
      line(92, [
        ['Dies', 40],
        ['Res', 120],
        ['Pecunia', 317],
      ]),
      line(101, [
        ['actus', 40],
        ['gesta', 120],
        ['mota', 317],
      ]),
      ...rows.slice(1),
    ];
    const header = { tag: 'header' as const, page: 1, x0: 35, y0: 88, x1: 360, y1: 110 };
    const taught = templateFromRegions(
      [area('date', 38, 100), area('description', 115, 280), area('amount', 312, 350), header],
      twoLines,
    );
    expect(taught.header?.length).toBeGreaterThan(1);
    (extractTextFromPdf as Mock).mockResolvedValue('');
    (extractTablesFromPdf as Mock).mockResolvedValue({ rowSets: [] });
    (extractTextAndLayoutFromPdf as Mock).mockResolvedValue({ text: '', rows: twoLines });
    const parser = new TaughtPdfParser(taught);
    const parsed = await parser.parse('/tmp/mock.pdf');
    expect(parsed.transactions).toHaveLength(2);
    expect(parser.isForeign).toBe(false);
  });

  it('gives the rows as read, with their places on the page', async () => {
    (extractTextFromPdf as Mock).mockResolvedValue('');
    (extractTablesFromPdf as Mock).mockResolvedValue({ rowSets: [] });
    (extractTextAndLayoutFromPdf as Mock).mockResolvedValue({ text: '', rows });
    const parser = new TaughtPdfParser(template);
    await parser.parse('/tmp/mock.pdf');
    expect(parser.rowsRead.map(read => read.at)).toEqual([
      { page: 1, y: 120 },
      { page: 1, y: 140 },
    ]);
  });
});
