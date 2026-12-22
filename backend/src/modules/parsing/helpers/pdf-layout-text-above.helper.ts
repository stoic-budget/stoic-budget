import type { PdfTextRow } from '../../../common/utils/pdf-parser.util';
import type { LaidOutRow } from './pdf-layout-columns.helper';
import { openTransaction } from './pdf-layout-open-row.helper';
import type { RowDate } from './pdf-layout-row-date.helper';
import type { LayoutTransaction } from './pdf-layout-table.helper';
import { isNextLine } from './pdf-layout-wrapped.helper';
import { isBalanceLabel, isTotalsLabel } from './statement-metadata.helper';

/** The text printed so far for a payment whose sum has not come yet. */
export interface TextAbove {
  words: string[];
  counterparty: string[];
  last: PdfTextRow;
}

/**
 * The `above` rule: a payment's text runs over one or more lines and its sum
 * closes it, on a line of its own or beside the last words ("Transfer to" /
 * "20.00"), the date printed once a day. Text waits for the next sum; the sum
 * is dated by the last date printed.
 */
export function readTextAbove(
  above: TextAbove | undefined,
  lines: PdfTextRow[],
  laidOut: LaidOutRow,
  day: RowDate | undefined,
): { above?: TextAbove; opened?: LayoutTransaction } {
  const last = lines[lines.length - 1];
  const joined = above && isNextLine(lines[0], above.last) ? above : undefined;
  const words = [...(joined?.words ?? []), ...(laidOut.text.description ?? [])];
  const counterparty = [...(joined?.counterparty ?? []), ...(laidOut.text.counterparty ?? [])];
  if (laidOut.amounts.length === 0) {
    return { above: { words, counterparty, last } };
  }
  const text = words.join(' ');
  if (!(day && text) || isBalanceLabel(text) || isTotalsLabel(text)) {
    return {};
  }
  const opened = openTransaction(day, {
    ...laidOut,
    text: { description: words, counterparty },
  });
  const movesMoney = opened.debit || opened.credit || opened.amount;
  return movesMoney ? { opened } : {};
}
