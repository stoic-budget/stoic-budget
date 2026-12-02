import { randomUUID } from 'node:crypto';
import { type DataSource, type EntityManager, IsNull, Not, Or } from 'typeorm';
import { toMinor } from '../../common/utils/money.util';
import {
  ActorType,
  AuditAction,
  AuditEvent,
  EntityType,
  Severity,
} from '../../entities/audit-event.entity';
import { TaxSource, Transaction } from '../../entities/transaction.entity';
import { AFTER_COMMIT } from './invoice-payment-parts';
import { type InvoiceFigures, invoiceFiguresOf } from './invoice-payment-tax';

/** What one workspace's pass found, as counts only: no row's name, text or amount is kept. */
export interface BackfillCounts {
  examined: number;
  changed: number;
  skippedLocked: number;
  skippedManual: number;
  /** In another currency than its invoices: needs the day's rate, left as it is. */
  skippedForeignCurrency: number;
  /** No longer only invoices' money (or no longer there): the engine's, left as it is. */
  skippedNotInvoices: number;
  unchanged: number;
  /** A row whose transaction threw (a lock timeout, bad data): left as it was; a re-run tries it again. */
  failed: number;
}

type Outcome = keyof Omit<BackfillCounts, 'examined' | 'failed'>;

export const emptyCounts = (): BackfillCounts => ({
  examined: 0,
  changed: 0,
  skippedLocked: 0,
  skippedManual: 0,
  skippedForeignCurrency: 0,
  skippedNotInvoices: 0,
  unchanged: 0,
  failed: 0,
});

const minorOf = (value: number | string | null) => (value === null ? null : toMinor(Number(value)));

/**
 * Whether the row already stores these figures: the rate, the amounts and the
 * reverse-charge mark. Not the source: a default- or rule-sourced row whose
 * figures already match is left as it is. When the figures differ and are
 * written, the source goes with them (`parsed`), as for a new payment.
 */
function stores(row: Transaction, figures: InvoiceFigures): boolean {
  return (
    row.taxRateId === figures.taxRateId &&
    row.taxReverseCharge === figures.taxReverseCharge &&
    minorOf(row.taxAmount) === minorOf(figures.taxAmount) &&
    minorOf(row.taxNetAmount) === minorOf(figures.taxNetAmount) &&
    minorOf(row.taxNotionalAmount) === minorOf(figures.taxNotionalAmount)
  );
}

/**
 * One row, in its own short transaction. The figures are computed first and
 * read-only; a row is written only when they differ from what it stores, and
 * never cleared. Inside a transaction `invoiceFiguresOf` answers AFTER_COMMIT
 * for a row in another currency (no day rate is looked up): that row is left.
 * A dry run takes the same path and writes nothing (and takes no lock).
 */
async function backfillRow(
  dataSource: DataSource,
  workspaceId: string,
  id: string,
  dryRun: boolean,
): Promise<Outcome> {
  return dataSource.transaction(async (manager: EntityManager) => {
    if (!dryRun) {
      await manager.query(
        'SELECT id FROM transactions WHERE id = $1 AND workspace_id = $2 FOR NO KEY UPDATE',
        [id, workspaceId],
      );
    }
    const rows = manager.getRepository(Transaction);
    const row = await rows.findOne({ where: { id, workspaceId } });
    if (!row || row.loanInterestOfId) return 'skippedNotInvoices';
    if (row.taxLocked) return 'skippedLocked';
    if (row.taxSource === TaxSource.MANUAL) return 'skippedManual';
    const figures = await invoiceFiguresOf(manager, row);
    if (figures === AFTER_COMMIT) return 'skippedForeignCurrency';
    if (!figures) return 'skippedNotInvoices';
    if (stores(row, figures)) return 'unchanged';
    if (dryRun) return 'changed';
    // The same guard as `syncInvoiceRows`: never over a locked or hand-picked row.
    const written = await rows.update(
      { id, workspaceId, taxLocked: false, taxSource: Or(IsNull(), Not(TaxSource.MANUAL)) },
      figures,
    );
    return written.affected ? 'changed' : 'skippedLocked';
  });
}

/** Income rows of the workspace with a payment on a receivable invoice, after `afterId`, by id. */
async function pageOf(
  dataSource: DataSource,
  workspaceId: string,
  afterId: string | null,
  pageSize: number,
): Promise<string[]> {
  const found: Array<{ id: string }> = await dataSource.query(
    `SELECT t.id FROM transactions t
      WHERE t.workspace_id = $1
        AND t.transaction_type = 'income'
        AND t.loan_interest_of_id IS NULL
        AND ($2::uuid IS NULL OR t.id > $2::uuid)
        AND EXISTS (
          SELECT 1 FROM payable_payments pp
            JOIN payables p ON p.id = pp.payable_id AND p.workspace_id = pp.workspace_id
           WHERE pp.transaction_id = t.id AND pp.workspace_id = $1
             AND p.source = 'invoice' AND p.direction = 'receivable')
      ORDER BY t.id LIMIT $3`,
    [workspaceId, afterId, pageSize],
  );
  return found.map(item => item.id);
}

/**
 * Brings the VAT figures of invoice-payment rows paid before #1202 in line
 * with their invoices (#1127), workspace by workspace, a row at a time.
 * Idempotent: a second run changes nothing.
 */
export async function backfillInvoiceVat(
  dataSource: DataSource,
  options: {
    dryRun: boolean;
    /** Only this workspace. */
    workspaceId?: string;
    pageSize?: number;
    /** A row that threw: its id and the error's code or name, never its message (it may quote values). */
    onFailure?: (workspaceId: string, id: string, reason: string) => void;
    onWorkspace?: (id: string, c: BackfillCounts) => void;
  },
): Promise<Record<string, BackfillCounts>> {
  const pageSize = options.pageSize ?? 300;
  const workspaces: Array<{ id: string }> = await dataSource.query(
    'SELECT id FROM workspaces WHERE ($1::uuid IS NULL OR id = $1::uuid) ORDER BY id',
    [options.workspaceId ?? null],
  );
  const result: Record<string, BackfillCounts> = {};
  for (const { id: workspaceId } of workspaces) {
    const counts = emptyCounts();
    let afterId: string | null = null;
    for (;;) {
      const ids = await pageOf(dataSource, workspaceId, afterId, pageSize);
      if (ids.length === 0) break;
      for (const id of ids) {
        counts.examined += 1;
        // Rows already committed stay committed: one that throws is counted
        // and the run goes on, so the trail below always says what happened.
        try {
          counts[await backfillRow(dataSource, workspaceId, id, options.dryRun)] += 1;
        } catch (error) {
          counts.failed += 1;
          const { code, name } = error as { code?: string; name?: string };
          options.onFailure?.(workspaceId, id, code ?? name ?? 'Error');
        }
      }
      afterId = ids[ids.length - 1];
    }
    if (counts.examined > 0) {
      result[workspaceId] = counts;
      options.onWorkspace?.(workspaceId, counts);
    }
  }
  return result;
}

/** The trail of a real run: one event, counts per workspace and nothing about any row. */
export async function recordBackfillRun(
  dataSource: DataSource,
  result: Record<string, BackfillCounts>,
): Promise<void> {
  const total = Object.values(result).reduce((sum, counts) => sum + counts.changed, 0);
  const meta = { operation: 'backfill_invoice_vat', issue: 1127, perWorkspace: result };
  const events = dataSource.getRepository(AuditEvent);
  await events.save(
    events.create({
      workspaceId: null,
      actorType: ActorType.SYSTEM,
      actorLabel: 'Operator command backfill:invoice-vat',
      entityType: EntityType.TRANSACTION,
      // No single row: the run's own id.
      entityId: randomUUID(),
      action: AuditAction.UPDATE,
      description: `Recomputed the VAT of invoice payments: ${total} rows changed in ${Object.keys(result).length} workspaces`,
      diff: { before: null, after: meta },
      meta,
      severity: Severity.INFO,
      isUndoable: false,
    }),
  );
}
