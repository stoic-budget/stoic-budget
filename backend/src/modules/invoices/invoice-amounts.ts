import { roundToScale } from '../../common/utils/money.util';
import { CreditNoteStatus } from '../../entities/credit-note.entity';
import { type Invoice, InvoiceStatus } from '../../entities/invoice.entity';

/**
 * An invoice's read model of what came off it: payments from its receivable,
 * credits from issued credit notes, and what that leaves. One place, so the
 * invoice page, the list, the e-mail and the share link read the same figures.
 */

/** Paid and credited past the total: what the issuer owes the client back. */
export type InvoiceWithAmounts = Invoice & { amountOwedBack: number };

/** What has arrived against the invoice, and what is still open. */
export const AMOUNT_PAID_SQL = 'COALESCE(payable.paid_amount, 0)';

/** What credit notes have taken back off the invoice. */
export const AMOUNT_CREDITED_SQL = `COALESCE((
  SELECT SUM(application."amount")
    FROM "credit_note_applications" application
    JOIN "credit_notes" note ON note."id" = application."credit_note_id"
   WHERE application."invoice_id" = invoice."id"
     AND note."status" = '${CreditNoteStatus.ISSUED}'
), 0)`;

/**
 * Paid and credited past the total, as far as credit notes caused it: what the issuer owes the
 * client back. A receivable edited away from the total promises nothing back by itself. The
 * invoice page, its share link, the receivable's row and the Received card all read this.
 */
export function owedBackOf(total: number, paid: number, credited: number): number {
  return Math.min(Math.max(roundToScale(paid + credited - total), 0), credited);
}

export function applyAmounts(
  invoice: Invoice,
  paid: unknown,
  credited: unknown,
): InvoiceWithAmounts {
  const amountPaid = roundToScale(Number(paid ?? 0));
  const amountCredited = roundToScale(Number(credited ?? 0));
  invoice.amountPaid = amountPaid;
  invoice.amountCredited = amountCredited;
  // What the client still owes: the credited part is not owed and was never
  // paid, so both come off the total. Paid and credited past the total is a
  // refund the issuer owes, never a negative amount due (#1749). The status
  // follows the receivable, which can be edited away from the total (a bank
  // fee taken off): a paid invoice asks for nothing, and money is promised
  // back only as far as a credit note caused the overpayment.
  const rest = roundToScale(Number(invoice.total) - amountPaid - amountCredited);
  invoice.amountDue = invoice.status === InvoiceStatus.PAID ? 0 : Math.max(rest, 0);
  return Object.assign(invoice, {
    amountOwedBack: owedBackOf(Number(invoice.total), amountPaid, amountCredited),
  });
}
