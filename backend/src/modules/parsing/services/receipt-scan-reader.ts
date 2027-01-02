import { Logger } from '@nestjs/common';
import { onePhotoAtATime } from '../../../common/utils/one-photo-at-a-time.util';
import { rasterizePdfPage } from '../../../common/utils/pdf-rasterize.util';
import { parsePdf } from '../../../common/utils/pdf-text.util';
import {
  type PhotoReading,
  photoReaderReady,
  readPhoto,
} from '../../../common/utils/photo-reader/read-photo';
import { startsAnotherReceipt } from '../helpers/receipt-boundary.helper';
import {
  MORE_THAN_ONE_RECEIPT_NOTE,
  pagesNotReadNote,
  pageUnreadableNote,
} from '../helpers/scan-reading-notes.helper';
import { type ReceiptLines, readReceiptLines } from '../receipt-lines/receipt-lines';
import { fromBoxes } from '../receipt-lines/rows';
import { type OcrResult, OcrService } from './ocr.service';

/**
 * A receipt's photo or scan: its text, with the list of goods when the reader that finds it read
 * it, or `not-read` when reading it did not finish, which must never pass for an empty receipt.
 */
export type ReceiptScan =
  { kind: 'read'; ocr: OcrResult; lines?: ReceiptLines } | { kind: 'not-read' };

type PhotoPage = Extract<PhotoReading, { kind: 'read' }>;

const NOT_READ: ReceiptScan = { kind: 'not-read' };
// Scripts the photo reader has no model for: when the person names one, Tesseract reads at once.
const TESSERACT_ONLY = new Set(['ara', 'heb', 'hin', 'kor']);

/**
 * Reads receipts from photos and scanned PDFs, one at a time in the whole backend. PP-OCR reads
 * them; Tesseract takes the scripts it does not know, and everything where it cannot run.
 * Bank statements are not read here: they keep Tesseract.
 */
export class ReceiptScanReader {
  private readonly logger = new Logger(ReceiptScanReader.name);

  constructor(private readonly ocr: OcrService) {}

  async readImage(image: Buffer, languages?: string[]): Promise<ReceiptScan> {
    if (this.photoReaderReads(languages)) {
      const reading = await readPhoto(image);
      if (reading.kind === 'read') return scanOf([reading]);
      if (reading.kind === 'failed') return NOT_READ;
    }
    return this.withTesseract(() =>
      this.ocr.extractTextFromImage(image, { languages, preprocess: true }),
    );
  }

  async readPdf(pdf: Buffer, languages?: string[]): Promise<ReceiptScan> {
    if (this.photoReaderReads(languages)) {
      const { numpages } = await parsePdf(pdf);
      const scan = await this.readPages(pdf, numpages);
      if (scan) return scan;
    }
    return this.withTesseract(() =>
      this.ocr.extractTextFromScannedPdf(pdf, { languages, preprocess: true }),
    );
  }

  private photoReaderReads(languages?: string[]): boolean {
    return !languages?.some(code => TESSERACT_ONLY.has(code)) && photoReaderReady();
  }

  /**
   * The first pages, one at a time, with the same limits and notes as `OcrService.readPdfPages`.
   * Null when the first page is Tesseract's: a script only it knows, nothing to read, or a photo
   * reader that does not run here.
   */
  private async readPages(pdf: Buffer, pageCount: number): Promise<ReceiptScan | null> {
    const pagesToRead = Math.min(Math.max(pageCount, 1), OcrService.MAX_SCANNED_PDF_PAGES);
    let note = pageCount > pagesToRead ? pagesNotReadNote(pagesToRead, pageCount) : undefined;
    const pages: PhotoPage[] = [];
    for (let page = 1; page <= pagesToRead; page += 1) {
      const reading = await this.readPage(pdf, page);
      if (page === 1 && reading.kind !== 'read') {
        return reading.kind === 'failed' ? NOT_READ : null;
      }
      // A blank back page is not read badly: it has nothing to read.
      if (reading.kind === 'blank') continue;
      if (reading.kind !== 'read') {
        note = pageUnreadableNote(page);
        break;
      }
      if (page > 1 && startsAnotherReceipt(textOf(pages), textOf([reading]))) {
        note = MORE_THAN_ONE_RECEIPT_NOTE;
        break;
      }
      pages.push(reading);
    }
    return scanOf(pages, note);
  }

  private async readPage(pdf: Buffer, page: number): Promise<PhotoReading> {
    let image: Buffer;
    try {
      image = await rasterizePdfPage(pdf, page);
    } catch (error) {
      this.logger.warn(`Page ${page} of a scanned receipt could not be rendered`, error);
      return { kind: 'failed' };
    }
    return readPhoto(image);
  }

  private async withTesseract(read: () => Promise<OcrResult>): Promise<ReceiptScan> {
    try {
      const ocr = await onePhotoAtATime(read);
      // Tesseract answers with no text also when it could not open the page.
      return ocr.text.trim() ? { kind: 'read', ocr } : NOT_READ;
    } catch (error) {
      this.logger.warn('Tesseract did not read a receipt', error);
      return NOT_READ;
    }
  }
}

/** The pages as one long receipt: each page's text below the one before it. */
function rowsOf(pages: PhotoPage[]) {
  let below = 0;
  return fromBoxes(
    pages.flatMap(page => {
      const top = below;
      below += page.height;
      return page.boxes.map(box => ({ ...box, q: box.q.map(([x, y]) => [x, y + top]) }));
    }),
  );
}

const textOf = (pages: PhotoPage[]) =>
  rowsOf(pages)
    .map(row => row.text.replace(/\s+/g, ' '))
    .join('\n');

function scanOf(pages: PhotoPage[], note?: string): ReceiptScan {
  const boxes = pages.flatMap(page => page.boxes);
  const length = boxes.reduce((sum, box) => sum + box.t.length, 0);
  return {
    kind: 'read',
    ocr: {
      text: textOf(pages),
      confidence: boxes.reduce((sum, box) => sum + box.c * box.t.length, 0) / length,
      preprocessed: false,
      notes: note ? [note] : [],
    },
    lines: readReceiptLines(rowsOf(pages)),
  };
}
