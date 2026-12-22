import type { PdfTextRow } from '../../../common/utils/pdf-parser.util';
import type { LayoutColumn } from './pdf-layout-columns.helper';
import { foldText } from './statement-date.helper';

/** Headings over a payment's state. */
const STATUS_HEADINGS = new Set(['status', 'statut', 'stato', 'estado', 'статус']);
/** States of a payment that moved no money. */
const NOT_DONE = new Set([
  'canceled',
  'cancelled',
  'declined',
  'failed',
  'rejected',
  'reverted',
  'storniert',
  'abgelehnt',
  'annule',
  'refuse',
  'annullato',
  'rifiutato',
  'cancelado',
  'rechazado',
  'отменен',
  'отменено',
  'отклонен',
  'отклонено',
]);

/** Whether the row's Status column says the payment was cancelled or declined. */
export function neverWentThrough(row: PdfTextRow, columns: readonly LayoutColumn[]): boolean {
  const status = columns.find(column => STATUS_HEADINGS.has(column.heading ?? ''));
  return (
    status !== undefined &&
    row.items.some(
      item =>
        item.x + item.width > status.x0 &&
        item.x < status.x1 + item.width &&
        NOT_DONE.has(foldText(item.text)),
    )
  );
}
