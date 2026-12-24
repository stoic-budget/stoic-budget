import { PDFDocument, rgb } from 'pdf-lib';
import { DocumentClassifierService } from '@/modules/parsing/services/document-classifier.service';
import { OcrService } from '@/modules/parsing/services/ocr.service';
import { TransactionTypeDetectorService } from '@/modules/parsing/services/transaction-type-detector.service';
import { UniversalAmountParser } from '@/modules/parsing/services/universal-amount-parser.service';
import { UniversalExtractorService } from '@/modules/parsing/services/universal-extractor.service';

/** What OCR reads on each page of the invented scan, by page number. */
const PAGE_TEXT: Record<number, string> = {
  1: 'ACME Store\n18.11.2026\nWireless Buds 40.00\nCharging Case 10.00',
  2: 'Gift wrap 5.00\nTOTAL 55.00 USD',
};
const pageText = (page: number) => PAGE_TEXT[page] ?? `Thank you for shopping\nPage ${page}`;

// A page "image" says which page it is; OCR answers with that page's text.
const rasterizePdfPage = vi.fn(async (_pdf: Buffer, page: number) => Buffer.from(`page-${page}`));
vi.mock('@/common/utils/pdf-rasterize.util', () => ({
  rasterizePdfPage: (pdf: Buffer, page: number) => rasterizePdfPage(pdf, page),
}));

const recognize = vi.fn(async (image: Buffer) => {
  const page = Number(/^page-(\d+)$/.exec(image.toString())?.[1] ?? 1);
  return { data: { text: pageText(page), confidence: 90 } };
});
vi.mock('tesseract.js', () => ({
  createWorker: vi.fn(async () => ({ recognize, terminate: vi.fn(async () => undefined) })),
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

/** A PDF of `pages` pages with no text layer, as a scanner makes it. */
async function scannedPdf(pages: number): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  for (let page = 0; page < pages; page += 1) {
    pdf
      .addPage([300, 400])
      .drawRectangle({ x: 20, y: 20, width: 260, height: 360, color: rgb(0.9, 0.9, 0.9) });
  }
  return Buffer.from(await pdf.save());
}

const extractor = new UniversalExtractorService(
  new UniversalAmountParser(),
  new TransactionTypeDetectorService(),
  new DocumentClassifierService(),
  new OcrService(),
);

describe('scanned PDF receipt pages', () => {
  beforeEach(() => {
    rasterizePdfPage.mockClear();
    recognize.mockClear();
  });

  it('reads the total printed on page 2 of a scan', async () => {
    const parsed = await extractor.extractFromPdf(await scannedPdf(2));

    expect(parsed.totalAmount).toBe(55);
    expect(parsed.currency).toBe('USD');
    expect(parsed.vendor).toBe('ACME Store');
    expect(parsed.lineItems.map(item => item.amount)).toEqual([40, 10, 5]);
    expect(parsed.validationIssues).toEqual([]);
  });

  it('renders and reads one page at a time, in order', async () => {
    await extractor.extractFromPdf(await scannedPdf(2));

    expect(rasterizePdfPage.mock.calls.map(([, page]) => page)).toEqual([1, 2]);
    expect(recognize).toHaveBeenCalledTimes(2);
  });

  it('reads no more than the first pages of a long scan, and says how many were left out', async () => {
    const pageCount = OcrService.MAX_SCANNED_PDF_PAGES + 2;
    const parsed = await extractor.extractFromPdf(await scannedPdf(pageCount));

    expect(rasterizePdfPage).toHaveBeenCalledTimes(OcrService.MAX_SCANNED_PDF_PAGES);
    expect(parsed.totalAmount).toBe(55);
    expect(parsed.validationIssues).toContain(
      `Only the first ${OcrService.MAX_SCANNED_PDF_PAGES} of ${pageCount} pages were read`,
    );
  });

  it('keeps the pages read before one that cannot be read, and says how far it got', async () => {
    rasterizePdfPage.mockImplementation(async (_pdf, page) => {
      if (page === 2) {
        throw new Error('pdftoppm timed out');
      }
      return Buffer.from(`page-${page}`);
    });
    try {
      const parsed = await extractor.extractFromPdf(await scannedPdf(3));

      expect(rasterizePdfPage).toHaveBeenCalledTimes(2);
      expect(parsed.vendor).toBe('ACME Store');
      expect(parsed.validationIssues).toContain('Only page 1 of 3 was read');
    } finally {
      rasterizePdfPage.mockImplementation(async (_pdf, page) => Buffer.from(`page-${page}`));
    }
  });

  it('books the total of the last page when an earlier page prints a running total', async () => {
    PAGE_TEXT[1] = `${PAGE_TEXT[1]}\nTOTAL 50.00 USD`;
    try {
      expect((await extractor.extractFromPdf(await scannedPdf(2))).totalAmount).toBe(55);
    } finally {
      PAGE_TEXT[1] = PAGE_TEXT[1].replace('\nTOTAL 50.00 USD', '');
    }
  });
});
