import { onePhotoAtATime } from '@/common/utils/one-photo-at-a-time.util';
import type { PhotoReading } from '@/common/utils/photo-reader/read-photo';
import { DocumentClassifierService } from '@/modules/parsing/services/document-classifier.service';
import type { OcrService } from '@/modules/parsing/services/ocr.service';
import { TransactionTypeDetectorService } from '@/modules/parsing/services/transaction-type-detector.service';
import { UniversalAmountParser } from '@/modules/parsing/services/universal-amount-parser.service';
import { UniversalExtractorService } from '@/modules/parsing/services/universal-extractor.service';

const reader = vi.hoisted(() => ({ ready: true, pages: [] as unknown[], reads: 0 }));
vi.mock('@/common/utils/photo-reader/read-photo', () => ({
  photoReaderReady: () => reader.ready,
  readPhoto: async () => reader.pages[reader.reads++],
}));
vi.mock('@/common/utils/pdf-rasterize.util', () => ({
  rasterizePdfPage: async (_pdf: Buffer, page: number) => Buffer.from(`page-${page}`),
}));
vi.mock('@/common/utils/pdf-text.util', () => ({
  parsePdf: async (pdf: Buffer) => ({ text: '', numpages: Number(pdf.toString()) }),
}));

/** A page as the photo reader gives it: on each row a text on the left and one on the right. */
const page = (...rows: [string, string?][]): PhotoReading => ({
  kind: 'read',
  height: rows.length * 40,
  boxes: rows.flatMap(([left, right], i) => {
    const box = (t: string, x0: number, x1: number) => {
      const [top, bottom] = [i * 40 + 5, i * 40 + 35];
      return { q: [[x0, top], [x1, top], [x1, bottom], [x0, bottom]], t, c: 0.95 };
    };
    return [box(left, 10, 10 + left.length * 14), ...(right ? [box(right, 400 - right.length * 14, 400)] : [])];
  }),
});
const ITEMS: [string, string?][] = [
  ['ACME Store'],
  ['18.11.2026'],
  ['Wireless Buds', '40.00'],
  ['Charging Case', '10.00'],
];
const LIST = [
  { description: 'Wireless Buds', amount: 40 },
  { description: 'Charging Case', amount: 10 },
];

const tesseract = {
  extractTextFromImage: vi.fn(),
  extractTextFromScannedPdf: vi.fn(),
};
const extractor = new UniversalExtractorService(
  new UniversalAmountParser(),
  new TransactionTypeDetectorService(),
  new DocumentClassifierService(),
  tesseract as unknown as OcrService,
);
const readPhoto = (...pages: PhotoReading[]) => {
  Object.assign(reader, { pages, reads: 0 });
  return extractor.extractFromImage(Buffer.from('photo'), 'image/jpeg', { scanType: 'receipt' });
};
const readPdf = (...pages: PhotoReading[]) => {
  Object.assign(reader, { pages, reads: 0 });
  return extractor.extractFromPdf(Buffer.from(String(pages.length)), { scanType: 'receipt' });
};

describe('receipts read from photos and scans', () => {
  beforeEach(() => {
    reader.ready = true;
    const text = 'ACME Store\n18.11.2026\nWireless Buds 40.00\nTOTAL 40.00 USD';
    for (const read of Object.values(tesseract)) {
      read.mockReset().mockResolvedValue({ text, confidence: 0.9, preprocessed: true });
    }
  });

  it('keeps the list a draft even when it adds up', async () => {
    const parsed = await readPhoto(page(...ITEMS, ['TOTAL USD', '50.00']));

    expect(parsed).toMatchObject({
      vendor: 'ACME Store',
      totalAmount: 50,
      currency: 'USD',
      lineItems: [],
      draftLineItems: LIST,
      documentType: 'receipt',
      transactionType: 'expense',
      validationIssues: [],
    });
    expect(tesseract.extractTextFromImage).not.toHaveBeenCalled();
  });

  it('keeps the list when it does not add up', async () => {
    const parsed = await readPhoto(page(...ITEMS, ['TOTAL USD', '57.00']));

    expect(parsed).toMatchObject({ totalAmount: 57, lineItems: [], draftLineItems: LIST });
    expect(parsed.validationIssues).toEqual(['Line items sum (50.00) does not match the total']);
  });

  it('reads three decimals as decimals where the currency has them', async () => {
    const parsed = await readPhoto(
      page(
        ['ACME Store'],
        ['18.11.2026'],
        ['Wireless Buds', '2.345'],
        ['Charging Case', '1.255'],
        ['TOTAL KWD', '3.600'],
      ),
    );

    expect(parsed).toMatchObject({
      currency: 'KWD',
      totalAmount: 3.6,
      draftLineItems: [
        { description: 'Wireless Buds', amount: 2.345 },
        { description: 'Charging Case', amount: 1.255 },
      ],
    });
  });

  it.each([
    ['5,000', 'TOTAL JPY', 'JPY', 5000],
    ['7 209', 'TOTAL KZT', 'KZT', 7209],
  ])('takes %s on a receipt without cents for thousands', async (figure, label, currency, totalAmount) => {
    const parsed = await readPhoto(
      page(['ACME Store'], ['18.11.2026'], ['Wireless Buds', figure], [label, figure]),
    );
    expect(parsed).toMatchObject({ totalAmount, currency });
  });

  it('takes the currency from the row of the total it stores', async () => {
    const parsed = await readPhoto(
      page(...ITEMS, ['TOTAL EUR', '50.00'], ['TOTAL PLN', '215.00'], ['CARD PLN', '215.00']),
    );
    expect([
      [50, 'EUR'],
      [215, 'PLN'],
    ]).toContainEqual([parsed.totalAmount, parsed.currency]);
  });

  it('takes a receipt for an expense also when its words look like a bank statement', async () => {
    const pages = page(
      ['Account statement'],
      ['Opening balance', '100.00'],
      ['Closing balance', '50.00'],
      ...ITEMS,
      ['TOTAL USD', '50.00'],
    );
    expect(await readPhoto(pages)).toMatchObject({
      documentType: 'receipt',
      transactionType: 'expense',
    });
    Object.assign(reader, { pages: [pages], reads: 0 });
    const unsaid = await extractor.extractFromImage(Buffer.from('photo'), 'image/jpeg', {});
    expect(unsaid.documentType).toBe('bank_statement');
  });

  it('reads with Tesseract in the same queue', async () => {
    let done = () => {};
    const other = onePhotoAtATime(() => new Promise<void>(resolve => (done = resolve)));
    const parsed = readPhoto({ kind: 'blank' });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(tesseract.extractTextFromImage).not.toHaveBeenCalled();

    done();
    await other;
    expect((await parsed).totalAmount).toBe(40);
  });

  it('does not take a read that never finished for an empty receipt', async () => {
    for (const parsed of [await readPhoto({ kind: 'failed' }), await readPdf({ kind: 'failed' })]) {
      expect(parsed).toMatchObject({ lineItems: [], validationIssues: ['scan_not_read'] });
      expect(parsed.totalAmount).toBeUndefined();
    }
    expect(tesseract.extractTextFromImage).not.toHaveBeenCalled();
    expect(tesseract.extractTextFromScannedPdf).not.toHaveBeenCalled();
  });

  it.each(['unsupported', 'blank', 'unavailable'] as const)('hands a photo answered %s to Tesseract', async kind => {
    for (const parsed of [await readPhoto({ kind }), await readPdf({ kind })]) {
      expect(parsed).toMatchObject({
        totalAmount: 40,
        lineItems: [],
        draftLineItems: [{ description: 'Wireless Buds', amount: 40 }],
      });
    }
    expect(tesseract.extractTextFromImage).toHaveBeenCalledTimes(1);
    expect(tesseract.extractTextFromScannedPdf).toHaveBeenCalledTimes(1);
  });

  it('reads with Tesseract when the models are missing or the person named a script they lack', async () => {
    reader.ready = false;
    expect((await readPhoto()).totalAmount).toBe(40);
    reader.ready = true;
    await extractor.extractFromImage(Buffer.from('photo'), 'image/jpeg', { ocrLanguages: ['heb'] });

    expect(reader.reads).toBe(0);
    expect(tesseract.extractTextFromImage).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['fails', () => tesseract.extractTextFromImage.mockRejectedValue(new Error('worker died'))],
    [
      'finds no text',
      () => tesseract.extractTextFromImage.mockResolvedValue({ text: ' ', confidence: 0, preprocessed: true }),
    ],
  ])('says the photo could not be read when Tesseract %s', async (_case, breakIt) => {
    breakIt();
    expect((await readPhoto({ kind: 'blank' })).validationIssues).toEqual(['scan_not_read']);
  });

  it('reads the pages of a scan as one long receipt, past a blank back page', async () => {
    const parsed = await readPdf(
      page(...ITEMS),
      { kind: 'blank' },
      page(['Gift wrap', '5.00'], ['TOTAL USD', '55.00']),
    );

    expect(parsed.totalAmount).toBe(55);
    expect(parsed.draftLineItems).toEqual([...LIST, { description: 'Gift wrap', amount: 5 }]);
    expect(parsed.validationIssues).toEqual([]);
  });

  it('keeps the pages before one that was not read, and names it', async () => {
    const parsed = await readPdf(page(...ITEMS), { kind: 'failed' });

    expect(parsed.draftLineItems).toEqual(LIST);
    expect(parsed.validationIssues).toContain('scan_page_unreadable:2');
  });

  it('stops before a page that starts another receipt', async () => {
    const parsed = await readPdf(
      page(...ITEMS, ['TOTAL USD', '50.00']),
      page(['Example Cafe'], ['19.11.2026'], ['Coffee', '4.50'], ['TOTAL USD', '4.50']),
    );

    expect(parsed).toMatchObject({ vendor: 'ACME Store', totalAmount: 50, draftLineItems: LIST });
    expect(parsed.validationIssues).toEqual(['scan_more_than_one_receipt']);
  });
});
