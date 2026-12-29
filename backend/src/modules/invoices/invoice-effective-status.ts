import { type Invoice, InvoiceStatus } from '../../entities/invoice.entity';
import { PayableStatus } from '../../entities/payable.entity';
import { overdueSql } from '../payables/payable-money';

/**
 * The status a user sees, in SQL, for an invoice joined to its receivable as
 * `payable`, with the workspace's day bound as `:today`.
 *
 * A draft or a void'd invoice is what the column says; anything else takes
 * 'paid' from the receivable the send opened, and 'overdue' from its due date:
 * an open invoice past its day is overdue the moment the day turns, not when
 * the morning sweep gets to its receivable (#1753). Late wins over part paid,
 * as on Income and in the ageing; what came in is still on the invoice. A
 * receivable stored as overdue whose day has not come reads as open again.
 * Computed in the query rather than per row so a list, its filter and its
 * count can never disagree.
 */
export const EFFECTIVE_STATUS_SQL = `CASE
  WHEN invoice.status IN ('${InvoiceStatus.DRAFT}', '${InvoiceStatus.VOID}') THEN invoice.status::text
  WHEN payable.status = '${PayableStatus.PAID}' THEN '${InvoiceStatus.PAID}'
  WHEN ${overdueSql('payable', ':today')} THEN '${InvoiceStatus.OVERDUE}'
  WHEN payable.status = '${PayableStatus.PARTIALLY_PAID}'
    OR (payable.status = '${PayableStatus.OVERDUE}' AND payable.paid_amount > 0)
    THEN '${InvoiceStatus.PARTIALLY_PAID}'
  ELSE invoice.status::text
END`;

export function applyEffectiveStatus(invoice: Invoice, status: unknown): Invoice {
  if (typeof status === 'string' && status) {
    invoice.status = status as InvoiceStatus;
  }
  return invoice;
}
