import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import {
  ActorType,
  AuditAction,
  AuditEvent,
  EntityType,
  Severity,
} from '../../entities/audit-event.entity';
import { setAsideRows } from '../transactions/helpers/set-aside-rows';
import { copiesElsewhere } from '../transactions/helpers/take-back-rows';

/** What one workspace's pass found, as counts only: no row's name, text or amount is kept. */
export interface RepairCounts {
  /** Statements in the trash. */
  statements: number;
  /** Of them, those whose rows still count (trashed before rows were set aside). */
  statementsToRepair: number;
  /** Rows set aside (dry run: that would be). */
  rowsSetAside: number;
  /** Rows elsewhere that count in their place (dry run: that would, by direct copies). */
  copiesCounting: number;
  /** Rows on a filed return in such a statement: left where they are. */
  skippedLocked: number;
  /** A statement whose transaction threw: left as it was; a re-run tries it again. */
  failed: number;
}

export const emptyCounts = (): RepairCounts => ({
  statements: 0,
  statementsToRepair: 0,
  rowsSetAside: 0,
  copiesCounting: 0,
  skippedLocked: 0,
  failed: 0,
});

export interface RepairOptions {
  dryRun: boolean;
  workspaceId?: string;
  onFailure?: (workspaceId: string, statementId: string, reason: string) => void;
  onWorkspace?: (workspaceId: string, counts: RepairCounts) => void;
}

type Candidate = { id: string; locked: boolean };

/** Counted rows of a statement still in the trash (the caller holds its lock). */
const countedRows = (tx: Pick<DataSource, 'query'>, workspaceId: string, statementId: string) =>
  tx.query(
    `SELECT id, tax_locked AS locked FROM transactions
      WHERE workspace_id = $1 AND statement_id = $2 AND is_duplicate = false ORDER BY id`,
    [workspaceId, statementId],
  ) as Promise<Candidate[]>;

/**
 * Statements put in the trash before rows were set aside (#1197) left the
 * copies of their rows hidden: the payment counted nowhere. Each such
 * statement's rows are set aside now, as moving it to the trash does today, so
 * the copies count in their place and a restore gives the rows their place
 * back. Per workspace; each statement is one short transaction that takes the
 * statement's row first and then the copies lock, in the order a restore does.
 * A second run changes nothing.
 */
export async function repairTrashedCopies(
  dataSource: DataSource,
  options: RepairOptions,
): Promise<Record<string, RepairCounts>> {
  const result: Record<string, RepairCounts> = {};
  const workspaces = (await dataSource.query(
    `SELECT DISTINCT workspace_id AS id FROM statements
      WHERE deleted_at IS NOT NULL AND workspace_id IS NOT NULL
        AND ($1::uuid IS NULL OR workspace_id = $1) ORDER BY workspace_id`,
    [options.workspaceId ?? null],
  )) as Array<{ id: string }>;
  for (const { id: workspaceId } of workspaces) {
    const counts = emptyCounts();
    result[workspaceId] = counts;
    const statements = (await dataSource.query(
      'SELECT id FROM statements WHERE workspace_id = $1 AND deleted_at IS NOT NULL ORDER BY id',
      [workspaceId],
    )) as Array<{ id: string }>;
    counts.statements = statements.length;
    if (options.dryRun) {
      for (const { id } of statements) {
        const rows = await countedRows(dataSource, workspaceId, id);
        if (rows.length === 0) continue;
        counts.statementsToRepair++;
        counts.skippedLocked += rows.filter(row => row.locked).length;
        counts.rowsSetAside += rows.filter(row => !row.locked).length;
      }
      counts.copiesCounting = await copiesElsewhere(
        dataSource,
        workspaceId,
        statements.map(row => row.id),
      );
    } else {
      for (const { id } of statements) {
        try {
          await repairStatement(dataSource, workspaceId, id, counts);
        } catch (error) {
          counts.failed++;
          options.onFailure?.(workspaceId, id, error instanceof Error ? error.name : 'Error');
        }
      }
    }
    options.onWorkspace?.(workspaceId, counts);
  }
  return result;
}

async function repairStatement(
  dataSource: DataSource,
  workspaceId: string,
  statementId: string,
  counts: RepairCounts,
): Promise<void> {
  await dataSource.transaction(async tx => {
    // A restore at the same moment holds this row: wait, then see it back.
    const [trashed] = await tx.query(
      `SELECT id FROM statements WHERE workspace_id = $1 AND id = $2 AND deleted_at IS NOT NULL
        FOR UPDATE`,
      [workspaceId, statementId],
    );
    if (!trashed) return;
    const rows = await countedRows(tx, workspaceId, statementId);
    if (rows.length === 0) return;
    // A row on a filed return stays counted: setting it aside would change that return.
    const free = rows.filter(row => !row.locked).map(row => row.id);
    counts.statementsToRepair++;
    counts.skippedLocked += rows.length - free.length;
    counts.rowsSetAside += free.length;
    counts.copiesCounting += await setAsideRows(tx, workspaceId, free);
  });
}

/** One audit event for a real run: the counts of every workspace, no row. */
export async function recordRepairRun(
  dataSource: DataSource,
  result: Record<string, RepairCounts>,
): Promise<void> {
  const total = Object.values(result).reduce((sum, counts) => sum + counts.rowsSetAside, 0);
  const meta = { operation: 'repair_trashed_copies', issue: 1217, perWorkspace: result };
  const events = dataSource.getRepository(AuditEvent);
  await events.save(
    events.create({
      workspaceId: null,
      actorType: ActorType.SYSTEM,
      actorLabel: 'Operator command repair:trashed-copies',
      entityType: EntityType.STATEMENT,
      // No single statement: the run's own id.
      entityId: randomUUID(),
      action: AuditAction.UPDATE,
      description: `Set aside the rows of statements trashed earlier: ${total} rows in ${Object.keys(result).length} workspaces`,
      diff: { before: null, after: meta },
      meta,
      severity: Severity.INFO,
      isUndoable: false,
    }),
  );
}
