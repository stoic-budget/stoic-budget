import type { LineItem, ParsedDocument } from '../interfaces/parsed-document.interface';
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
 * The total worth storing for a photographed receipt; none when it is not sure, as a wrong total is
 * worse than an empty one. The list's total counts when the goods add up to it; otherwise only when
 * the total found in the words alone is the same. On 92 real receipts that left 1 wrong total and
 * 10 empty ones; the list's total alone left 4 wrong, the words alone 19.
 */
export function sureTotal(lines: ReceiptLines, inWords: number | undefined): number | undefined {
  const total = lines.total ?? undefined;
  return lines.outcome === 'checked' || total === inWords ? total : undefined;
}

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
  return withOcrReading(
    { ...parsed, lineItems: [], draftLineItems: lines ? itemsOf(lines) : parsed.lineItems },
    ocr,
  );
}

const itemsOf = (lines: ReceiptLines): LineItem[] =>
  lines.items.map(({ name, amount }) => ({ description: name, amount }));
