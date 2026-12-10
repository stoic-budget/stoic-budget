import { Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { notInVersionWorkspace } from '../../common/workspaces/version-workspaces';
import { TaxSource } from '../../entities/transaction.entity';
import { syncInvoiceRows } from '../payables/invoice-payment-tax';

/**
 * The writes behind a return's invoice rows. Reading a return never writes: these run when a rate
 * is entered by hand, on a schedule (a provider's rate announces nothing) and before filing.
 */

/** Unfiled rows paying an invoice that still wait for a rate. */
const WAITING = 't.tax_amount IS NULL';
/** Those, and the ones converted from another currency, whose figures a changed rate changes. */
const CONVERTED = `(${WAITING} OR EXISTS (SELECT 1 FROM payable_payments p
    JOIN invoices i ON i.payable_id = p.payable_id AND i.workspace_id = p.workspace_id
   WHERE p.transaction_id = t.id AND p.workspace_id = t.workspace_id
     AND UPPER(i.currency) <> UPPER(t.currency)))`;

const select = (columns: string, which: string, workspace: string) => `
  SELECT ${columns} FROM transactions t
   WHERE ${workspace} NOT t.tax_locked AND t.tax_source = $1 AND ${which}
     AND EXISTS (SELECT 1 FROM payable_payments pp
                  WHERE pp.transaction_id = t.id AND pp.workspace_id = t.workspace_id)`;

const logger = new Logger('WaitingInvoiceRows');

/**
 * Works out the rows' invoice figures again: the waiting ones, or with `rateChanged` every
 * unfiled converted one. A filed (locked) row and a rate picked by hand are never touched. A row
 * whose rate lookup fails stays as it is, and is tried again next time.
 */
export async function refreshInvoiceRows(
  manager: EntityManager,
  workspaceId: string,
  { rateChanged = false } = {},
): Promise<void> {
  const rows: Array<{ id: string }> = await manager.query(
    select('t.id', rateChanged ? CONVERTED : WAITING, 't.workspace_id = $2 AND'),
    [TaxSource.PARSED, workspaceId],
  );
  for (const { id } of rows) {
    await syncInvoiceRows(manager, workspaceId, [id]).catch((error: unknown) =>
      logger.warn(`Could not work out the invoice VAT of row ${id}: ${String(error)}`),
    );
  }
}

export async function workspacesWithWaitingRows(manager: EntityManager): Promise<string[]> {
  const rows: Array<{ workspace_id: string }> = await manager.query(
    // A past version keeps the figures it was copied with.
    select('DISTINCT t.workspace_id', WAITING, `${notInVersionWorkspace('t.workspace_id')} AND`),
    [TaxSource.PARSED],
  );
  return rows.map(row => row.workspace_id);
}
