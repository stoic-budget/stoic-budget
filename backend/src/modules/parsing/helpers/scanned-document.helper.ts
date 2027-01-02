import type { ParsedDocument } from '../interfaces/parsed-document.interface';
import type { ReceiptLines } from '../receipt-lines/receipt-lines';
import { withOcrReading } from '../services/ocr.service';
import type { ReceiptScan } from '../services/receipt-scan-reader';
import { NOT_READ_NOTE } from './scan-reading-notes.helper';

/** A document nothing was read from. */
export const emptyDocument = (): ParsedDocument => ({
  documentType: 'unknown',
  transactionType: 'unknown',
  lineItems: [],
  confidence: 0,
  extractionMethod: 'regex',
  fieldConfidence: {},
  validationIssues: [],
  language: undefined,
});

/**
 * The document a receipt's photo or scan shows; `readText` finds the shop, date, currency and tax
 * in its text. The item lines are only ever a draft, also when they add up: a person confirms
 * them. A scan that was not read says so instead of passing for an empty receipt.
 */
export async function documentOfScan(
  scan: ReceiptScan,
  readText: (text: string, lines?: ReceiptLines) => Promise<ParsedDocument>,
): Promise<ParsedDocument> {
  if (scan.kind === 'not-read') {
    return { ...emptyDocument(), extractionMethod: 'ocr_regex', validationIssues: [NOT_READ_NOTE] };
  }
  const { ocr, lines } = scan;
  // Tesseract's text has no places, so its lines come from the text, as they always did.
  const parsed = await readText(ocr.text, lines);
  const draftLineItems = lines ? parsed.draftLineItems : parsed.lineItems;
  const validationIssues = [...parsed.validationIssues];
  const sum = (draftLineItems ?? []).reduce((total, item) => total + item.amount, 0);
  // The total and the goods come from one reading: where they differ, one of them may be misread.
  if (lines?.outcome === 'draft' && sum && parsed.totalAmount) {
    if (Math.abs(sum - parsed.totalAmount) >= 0.01) {
      validationIssues.push(`Line items sum (${sum.toFixed(2)}) does not match the total`);
    }
  }
  return withOcrReading({ ...parsed, lineItems: [], draftLineItems, validationIssues }, ocr);
}
