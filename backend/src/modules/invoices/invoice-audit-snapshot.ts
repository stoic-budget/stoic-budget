/**
 * An invoice's own columns for the audit trail's "before" (#1391): what the
 * delete removed, and what an undo puts back. Its lines and other relations are
 * left out, so restoring the row never writes them a second time.
 */
export function invoiceColumns(invoice: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(invoice).filter(
      ([, value]) => value === null || typeof value !== 'object' || value instanceof Date,
    ),
  );
}
