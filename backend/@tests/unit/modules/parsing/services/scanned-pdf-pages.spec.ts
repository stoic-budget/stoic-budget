import { isDateReadingNote } from '@/common/utils/document-date.util';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PDFDocument, rgb } from 'pdf-lib';
import type { ParsedDocument } from '@/modules/parsing/interfaces/parsed-document.interface';
import { DocumentClassifierService } from '@/modules/parsing/services/document-classifier.service';
import { OcrService } from '@/modules/parsing/services/ocr.service';
import { TransactionTypeDetectorService } from '@/modules/parsing/services/transaction-type-detector.service';
import { UniversalAmountParser } from '@/modules/parsing/services/universal-amount-parser.service';
import { UniversalExtractorService } from '@/modules/parsing/services/universal-extractor.service';

/** The invented receipt of the issue: items on page 1, the total on page 2. */
const ACME_PAGE_1 = 'ACME Store\n18.11.2026\nWireless Buds 40.00\nCharging Case 10.00';
const ACME_PAGE_2 = 'Gift wrap 5.00\nTOTAL 55.00 USD';

/** What OCR reads on each page of the scan in hand, by page number; a missing page is blank. */
let pages: Record<number, string> = {};

// A page "image" says which page it is; OCR answers with that page's text.
const rasterizePdfPage = vi.fn(async (_pdf: Buffer, page: number) => Buffer.from(`page-${page}`));
vi.mock('@/common/utils/pdf-rasterize.util', () => ({
  rasterizePdfPage: (pdf: Buffer, page: number) => rasterizePdfPage(pdf, page),
}));

/** Every worker made, with the language data it loaded and the pages it read. */
const workers: { languages: string; pages: number[]; ended: boolean }[] = [];
/** What the workers did, in order: "read eng 1", "end eng"… */
const events: string[] = [];
let recognizeFailsOnPage: number | null = null;
vi.mock('tesseract.js', () => ({
  createWorker: vi.fn(async (languages: string) => {
    const worker = { languages, pages: [] as number[], ended: false };
    workers.push(worker);
    return {
      recognize: async (image: Buffer) => {
        const page = Number(/^page-(\d+)$/.exec(image.toString())?.[1] ?? 1);
        if (page === recognizeFailsOnPage) {
          throw new Error('recognize failed');
        }
        worker.pages.push(page);
        events.push(`read ${languages} ${page}`);
        const text = pages[page] ?? '';
        return { data: { text, confidence: text ? 90 : 0 } };
      },
      terminate: async () => {
        worker.ended = true;
        events.push(`end ${languages}`);
      },
    };
  }),
  OEM: { LSTM_ONLY: 1 },
}));

// Clean-up of the image is beside the point here: it hands the page back as it came.
vi.mock('sharp', () => ({
  __esModule: true,
  default: (image: Buffer) => {
    const chain = {
      grayscale: () => chain,
      normalize: () => chain,
      sharpen: () => chain,
      toBuffer: async () => image,
    };
    return chain;
  },
}));

/** A PDF of `count` pages with no text layer, as a scanner makes it. */
async function scannedPdf(count: number): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  for (let page = 0; page < count; page += 1) {
    pdf
      .addPage([300, 400])
      .drawRectangle({ x: 20, y: 20, width: 260, height: 360, color: rgb(0.9, 0.9, 0.9) });
  }
  return Buffer.from(await pdf.save());
}

const ocr = new OcrService();
const extractor = new UniversalExtractorService(
  new UniversalAmountParser(),
  new TransactionTypeDetectorService(),
  new DocumentClassifierService(),
  ocr,
);
const readScan = async (count: number) => extractor.extractFromPdf(await scannedPdf(count));
/** The items read off a scan: a draft, never the receipt's own list. */
const amounts = ({ lineItems, draftLineItems }: ParsedDocument) => {
  expect(lineItems).toEqual([]);
  return draftLineItems?.map(item => item.amount);
};

describe('scanned PDF receipt pages', () => {
  // Language data the workers may load: only that the files are there matters.
  const langDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-lang-'));
  const previousLangPath = process.env.OCR_LANG_PATH;
  beforeAll(() => {
    for (const language of ['eng', 'rus']) {
      fs.writeFileSync(path.join(langDir, `${language}.traineddata`), '');
    }
    process.env.OCR_LANG_PATH = langDir;
    // Without the photo reader's models Tesseract reads receipts too.
    process.env.RECEIPT_OCR_MODELS_PATH = path.join(langDir, 'none');
  });
  afterAll(() => {
    process.env.OCR_LANG_PATH = previousLangPath;
    delete process.env.RECEIPT_OCR_MODELS_PATH;
    fs.rmSync(langDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    pages = { 1: ACME_PAGE_1, 2: ACME_PAGE_2 };
    workers.length = 0;
    events.length = 0;
    recognizeFailsOnPage = null;
    rasterizePdfPage.mockClear();
  });

  it('reads the total printed on page 2 of a scan', async () => {
    const parsed = await readScan(2);

    expect(parsed.totalAmount).toBe(55);
    expect(parsed.currency).toBe('USD');
    expect(parsed.vendor).toBe('ACME Store');
    expect(amounts(parsed)).toEqual([40, 10, 5]);
    expect(parsed.validationIssues).toEqual([]);
  });

  it('renders the pages one at a time, in order, and reads them all with one worker', async () => {
    await readScan(3);

    expect(rasterizePdfPage.mock.calls.map(([, page]) => page)).toEqual([1, 2, 3]);
    expect(workers).toEqual([{ languages: 'eng', pages: [1, 2, 3], ended: true }]);
  });

  it('reads page 2 onwards in the language found on page 1', async () => {
    pages = { 1: 'Магазин Пример\n18.11.2026', 2: 'ИТОГО 55.00' };
    await readScan(2);

    // Page 1 is read in English to find the script, then in Russian; page 2 only in Russian.
    expect(workers.map(({ languages, pages: read }) => ({ languages, read }))).toEqual([
      { languages: 'eng', read: [1] },
      { languages: 'rus', read: [1, 2] },
    ]);
    // The English worker is done with once the language is known: one worker per page after.
    expect(events).toEqual(['read eng 1', 'read rus 1', 'end eng', 'read rus 2', 'end rus']);
  });

  it('does not count a blank back page against how sure the reading is', async () => {
    pages = { 1: ACME_PAGE_1 };
    const result = await ocr.extractTextFromScannedPdf(await scannedPdf(2));

    expect(result.confidence).toBeCloseTo(0.9);
    expect(result.text).toBe(ACME_PAGE_1);
  });

  it('leaves page-number footers out of the items, however OCR reads them', async () => {
    pages = {
      1: `${ACME_PAGE_1}\nPage 1 of 2`,
      2: `${ACME_PAGE_2}\nPage lofl`,
    };
    const parsed = await readScan(2);

    expect(parsed.totalAmount).toBe(55);
    expect(amounts(parsed)).toEqual([40, 10, 5]);
    expect(parsed.validationIssues).toEqual([]);
  });

  it('reads no more than the first pages of a long scan, and notes which were read', async () => {
    const count = OcrService.MAX_SCANNED_PDF_PAGES + 2;
    for (let page = 3; page <= count; page += 1) {
      pages[page] = `Thank you for shopping\nPage ${page} of ${count}`;
    }
    const parsed = await readScan(count);

    expect(rasterizePdfPage).toHaveBeenCalledTimes(OcrService.MAX_SCANNED_PDF_PAGES);
    expect(parsed.totalAmount).toBe(55);
    expect(amounts(parsed)).toEqual([40, 10, 5]);
    expect(parsed.validationIssues).toEqual([
      `scan_pages_not_read:${OcrService.MAX_SCANNED_PDF_PAGES}:${count}`,
    ]);
  });

  it.each([
    ['cannot be rendered', () => {
      rasterizePdfPage.mockImplementationOnce(async (_pdf, page) => Buffer.from(`page-${page}`));
      rasterizePdfPage.mockImplementationOnce(async () => {
        throw new Error('pdftoppm timed out');
      });
    }],
    ['cannot be recognized', () => {
      recognizeFailsOnPage = 2;
    }],
  ])('keeps the pages before one that %s, and names that page', async (_case, breakPage2) => {
    breakPage2();
    const parsed = await readScan(3);

    expect(rasterizePdfPage).toHaveBeenCalledTimes(2);
    expect(parsed.vendor).toBe('ACME Store');
    expect(parsed.validationIssues).toContain('scan_page_unreadable:2');
    expect(workers.every(worker => worker.ended)).toBe(true);
  });

  it('falls back as before when page 1 cannot be read', async () => {
    recognizeFailsOnPage = 1;
    const result = await ocr.extractTextFromScannedPdf(await scannedPdf(2));

    expect(result).toEqual({ text: '', confidence: 0.3, preprocessed: false });
    expect(workers.every(worker => worker.ended)).toBe(true);
  });

  it('stops before a page that starts another receipt, rather than mixing the two', async () => {
    pages = {
      1: 'ACME Store\n18.11.2026\nWireless Buds 40.00\nTOTAL 40.00 USD',
      2: 'Example Cafe\n19.11.2026\nCoffee 4.50\nTOTAL 4.50 USD',
    };
    const parsed = await readScan(2);

    expect(parsed.vendor).toBe('ACME Store');
    expect(parsed.totalAmount).toBe(40);
    expect(parsed.date?.toISOString().slice(0, 10)).toBe('2026-11-18');
    expect(parsed.validationIssues).toEqual(['scan_more_than_one_receipt']);
  });

  it.each([
    ['the same date', '18.11.2026\n'],
    ['no date', ''],
  ])(
    'stops before a third page that starts another receipt with %s, after a total on page 2',
    async (_case, date) => {
      pages[3] = `Example Cafe\n${date}Coffee 4.50\nTOTAL 4.50 USD`;
      const parsed = await readScan(3);

      expect(parsed.vendor).toBe('ACME Store');
      expect(parsed.totalAmount).toBe(55);
      expect(parsed.validationIssues).toEqual(['scan_more_than_one_receipt']);
    },
  );

  it('stops before another receipt after a blank first page', async () => {
    pages = {
      2: 'ACME Store\n18.11.2026\nWireless Buds 40.00\nTOTAL 40.00 USD',
      3: 'Example Cafe\n19.11.2026\nCoffee 4.50\nTOTAL 4.50 USD',
    };
    const parsed = await readScan(3);

    expect(parsed.vendor).toBe('ACME Store');
    expect(parsed.totalAmount).toBe(40);
    expect(parsed.validationIssues).toEqual(['scan_more_than_one_receipt']);
  });

  it.each([
    ['the same date', '18.11.2026\n'],
    ['no date', ''],
  ])('stops before a second receipt from the same shop with %s', async (_case, date) => {
    pages = {
      1: 'ACME Store\n18.11.2026\nWireless Buds 40.00\nTOTAL 40.00 USD',
      2: `ACME Store\n${date}Coffee 4.50\nTOTAL 4.50 USD`,
    };
    const parsed = await readScan(2);

    expect(parsed.totalAmount).toBe(40);
    expect(amounts(parsed)).toEqual([40]);
    expect(parsed.validationIssues).toEqual(['scan_more_than_one_receipt']);
  });

  it.each([
    ['no item lines', 'ACME Store\n18.11.2026\nTOTAL 40.00 USD'],
    ['its price alone on the next line', 'ACME Store\n18.11.2026\nWireless Buds\n40.00\nTOTAL 40.00 USD'],
  ])('stops before a second receipt from the same shop after a first with %s', async (_case, page1) => {
    pages = { 1: page1, 2: 'ACME Store\n18.11.2026\nCoffee 4.50\nTOTAL 4.50 USD' };
    const parsed = await readScan(2);

    expect(parsed.totalAmount).toBe(40);
    expect(parsed.validationIssues).toContain('scan_more_than_one_receipt');
  });

  it('reads on past the shop name again when page 2 adds tax to the running total of page 1', async () => {
    pages = {
      1: `${ACME_PAGE_1}\nTOTAL 50.00 USD`,
      2: 'ACME Store\nGift wrap 5.00\nTax 5.50\nTOTAL 60.50 USD',
    };
    const parsed = await readScan(2);

    expect(parsed.totalAmount).toBe(60.5);
    expect(parsed.validationIssues).not.toContain('scan_more_than_one_receipt');
  });

  it('reads on past the shop name again when page 2 finishes the running total of page 1', async () => {
    pages = { 1: `${ACME_PAGE_1}\nTOTAL 50.00 USD`, 2: `ACME Store\n${ACME_PAGE_2}` };
    const parsed = await readScan(2);

    expect(parsed.totalAmount).toBe(55);
    expect(parsed.validationIssues).not.toContain('scan_more_than_one_receipt');
  });

  it.each([
    ['the shop name again on page 2', { 2: `ACME Store\n${ACME_PAGE_2}` }],
    ['a return-by date on page 2', { 2: `${ACME_PAGE_2}\nReturn by 18.12.2026` }],
    [
      'the same US date written two ways',
      { 1: ACME_PAGE_1.replace('18.11.2026', '11/05/2026'), 2: `Nov 5, 2026\n${ACME_PAGE_2}` },
    ],
  ])('reads the total on page 2 of one receipt with %s', async (_case, changed) => {
    pages = { ...pages, ...changed };
    const parsed = await readScan(2);

    expect(parsed.totalAmount).toBe(55);
    // A date that reads both ways has its own note; nothing else is said.
    expect(parsed.validationIssues?.filter(issue => !isDateReadingNote(issue))).toEqual([]);
  });

  it('says the scan could not be read when no text is found at all', async () => {
    pages = {};
    const count = OcrService.MAX_SCANNED_PDF_PAGES + 3;
    const parsed = await readScan(count);

    expect(parsed.totalAmount).toBeUndefined();
    expect(parsed.validationIssues).toEqual(['scan_not_read']);
  });

  it('books the final total over a running total on page 1 when both name the currency', async () => {
    pages[1] = `${ACME_PAGE_1}\nTOTAL 50.00 USD`;

    expect((await readScan(2)).totalAmount).toBe(55);
  });
});
