import type { EntityManager } from 'typeorm';
import { roundToScale } from '../../common/utils/money.util';
import { type Payable, PayableDirection, PayableStatus } from '../../entities/payable.entity';
import { AMOUNT_CREDITED_SQL, AMOUNT_PAID_SQL, owedBackOf } from '../invoices/invoice-amounts';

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

/**
 * What each receivable's invoice owes back to the client, by receivable id: the invoice page's
 * own figure, so the row and the Received card never promise back what the page does not
 * (#1749). Every invoiced receivable of the workspace when no ids are given.
 */
export async function invoiceOwedBack(
  manager: Pick<EntityManager, 'query'>,
  workspaceId: string,
  payableIds?: string[],
): Promise<Map<string, number>> {
  if (payableIds?.length === 0) {
    return new Map();
  }
  const rows: Array<{ id: string; total: string; paid: string; credited: string }> =
    await manager.query(
      `SELECT invoice."payable_id" AS id, invoice."total" AS total,
              ${AMOUNT_PAID_SQL} AS paid, ${AMOUNT_CREDITED_SQL} AS credited
         FROM "invoices" invoice
         JOIN "payables" payable
           ON payable."id" = invoice."payable_id" AND payable."workspace_id" = $1
        WHERE invoice."workspace_id" = $1
          AND invoice."deleted_at" IS NULL
          AND ($2::uuid[] IS NULL OR invoice."payable_id" = ANY($2::uuid[]))`,
      [workspaceId, payableIds ?? null],
    );
  const figure = (value: string) => roundToScale(Number(value ?? 0));
  return new Map(
    rows.map(row => [
      row.id,
      owedBackOf(Number(row.total), figure(row.paid), figure(row.credited)),
    ]),
  );
}

/** Puts on each invoiced receivable's list row what its invoice owes back to the client. */
export async function stampInvoiceOwedBack(
  manager: Pick<EntityManager, 'query'>,
  workspaceId: string,
  bills: Payable[],
): Promise<void> {
  const receivables = bills.filter(bill => bill.direction === PayableDirection.RECEIVABLE);
  const owed = await invoiceOwedBack(
    manager,
    workspaceId,
    receivables.map(bill => bill.id),
  );
  for (const bill of receivables) {
    const owedBack = owed.get(bill.id);
    if (owedBack !== undefined) {
      Object.assign(bill, { invoiceOwedBack: owedBack });
    }
  }
}
