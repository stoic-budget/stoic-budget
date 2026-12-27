import type { EntityManager } from 'typeorm';
import { type Payable, PayableDirection, PayableStatus } from '../../entities/payable.entity';
import { AMOUNT_CREDITED_SQL } from '../invoices/invoice-amounts';

/**
 * Marks the list rows of receivables whose invoice was credited in full with nothing paid: issued
 * credit notes took its whole total, and the receivable is settled at zero with no payment. A
 * receivable at zero for any other reason (set by hand), one that money came in on (its row says
 * how much) or one edited back up is not marked, so the row never claims a credit nobody raised
 * or hides money that came in (#1749). One query for the page.
 */
export async function stampCreditedInFull(
  manager: Pick<EntityManager, 'query'>,
  workspaceId: string,
  bills: Payable[],
): Promise<void> {
  const ids = bills
    .filter(
      bill =>
        bill.direction === PayableDirection.RECEIVABLE &&
        bill.status === PayableStatus.PAID &&
        Number(bill.amount) === 0 &&
        Number(bill.paidAmount ?? 0) === 0,
    )
    .map(bill => bill.id);
  if (ids.length === 0) {
    return;
  }
  const rows: Array<{ id: string }> = await manager.query(
    `SELECT invoice."payable_id" AS id
       FROM "invoices" invoice
      WHERE invoice."workspace_id" = $1
        AND invoice."deleted_at" IS NULL
        AND invoice."payable_id" = ANY($2::uuid[])
        AND invoice."total" > 0
        AND ${AMOUNT_CREDITED_SQL} >= invoice."total"`,
    [workspaceId, ids],
  );
  const full = new Set(rows.map(row => row.id));
  for (const bill of bills) {
    if (full.has(bill.id)) {
      Object.assign(bill, { creditedInFull: true });
    }
  }
}
