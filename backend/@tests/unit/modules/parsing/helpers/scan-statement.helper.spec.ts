import { onePhotoAtATime } from '@/common/utils/one-photo-at-a-time.util';
import type { PdfTextRow } from '@/common/utils/pdf-parser.util';
import { datedMoneyLines, isBankStatementScan } from '@/modules/parsing/helpers/scan-statement.helper';

const ocrPdfLayout = vi.hoisted(() => vi.fn());
vi.mock('@/common/utils/pdf-ocr.util', () => ({ ocrPdfLayout }));
vi.mock('@/common/utils/pdf-parser.util', async importOriginal => ({
  ...(await importOriginal<typeof import('@/common/utils/pdf-parser.util')>()),
  extractTextLayerFromPdf: async () => '',
}));

/** A word is [text, x]. */
const row = (y: number, words: [string, number][]): PdfTextRow => ({
  page: 1,
  y,
  text: words.map(([text]) => text).join(' '),
  items: words.map(([text, x]) => ({ text, x, y, width: text.length * 5, height: 8, page: 1 })),
});

describe('datedMoneyLines', () => {
  it('counts lines that start with a date and carry money, whatever the headings say', () => {
    expect(
      datedMoneyLines([
        row(100, [['When', 40], ['What', 120], ['Left', 475]]),
        row(120, [['01-02-2025', 40], ['ACME', 120], ['Store', 145], ['12.50', 317], ['987.50', 470]]),
        row(140, [['03-02-2025', 40], ['Member', 120], ['One', 155], ['100.00', 382]]),
      ]),
    ).toBe(2);
  });

  it('counts no receipt line: a date alone, or money without a leading date', () => {
    expect(
      datedMoneyLines([
        row(40, [['01-02-2025', 40], ['14:32', 100]]),
        row(60, [['Wireless', 40], ['Buds', 90], ['12.50', 300]]),
        row(80, [['Total', 40], ['12.50', 300]]),
      ]),
    ).toBe(0);
  });
});

describe('isBankStatementScan of a scan without text', () => {
  it('reads its first page in turn with the receipts', async () => {
    ocrPdfLayout.mockResolvedValue({ text: 'Account statement\nOpening balance 100.00\nClosing balance 50.00' });
    let done = () => {};
    const other = onePhotoAtATime(() => new Promise<void>(resolve => (done = resolve)));
    const answer = isBankStatementScan(
      { path: '/tmp/scan.pdf', mimetype: 'application/pdf', originalname: 'scan.pdf' },
      {} as never,
    );
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(ocrPdfLayout).not.toHaveBeenCalled();

    done();
    await other;
    expect(await answer).toBe(true);
  });
});
