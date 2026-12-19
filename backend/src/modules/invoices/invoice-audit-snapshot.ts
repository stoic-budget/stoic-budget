import type { Invoice } from '../../entities/invoice.entity';

/**
 * What the audit trail keeps of an invoice a delete removed (#1391): which invoice it was and
 * its money, nothing else (no share link, notes or file). Not a copy to restore from: an
 * invoice delete is not undoable.
 */
export function invoiceSummary(invoice: Invoice): Record<string, unknown> {
  const { id, invoiceNumber, clientId, status, issueDate, dueDate, currency } = invoice;
  const { subtotal, taxTotal, total } = invoice;
  return {
    id,
    invoiceNumber,
    clientId,
    status,
    issueDate,
    dueDate,
    currency,
    subtotal,
    taxTotal,
    total,
  };
}
