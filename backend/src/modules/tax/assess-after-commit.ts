import type { EntityManager, QueryRunner } from 'typeorm';

/** A row whose tax is worked out once the transaction that wrote it commits. */
export interface PendingRow {
  workspaceId: string;
  id: string;
  /** The savepoint depth it was written at: a rolled-back savepoint drops it. */
  depth: number;
  /** Restored with an invoice's figures: checked against its payments first. */
  invoice?: boolean;
}

/** How deep in nested transactions (savepoints) the runner is; TypeORM keeps it, untyped. */
export const depthOf = (runner: QueryRunner): number =>
  (runner as unknown as { transactionDepth?: number }).transactionDepth ?? 0;

/** Rows waiting for their writer's commit, per query runner. `TransactionTaxSubscriber` drains it. */
export const pendingAssessments = new WeakMap<QueryRunner, PendingRow[]>();

let assessor: ((rows: PendingRow[]) => void) | null = null;

/** Set by the subscriber: what assesses rows once nothing is left to wait for. */
export function setAssessor(assess: (rows: PendingRow[]) => void): void {
  assessor = assess;
}

/**
 * Has the engine assess rows again after the manager's transaction commits,
 * or now when it is in none. For writers outside the tax module that cleared
 * a row's figures (an invoice payment taken off it) and cannot resolve tax
 * inside their transaction without holding a second connection.
 */
export function assessAfterCommit(
  manager: EntityManager,
  workspaceId: string,
  ids: string[],
  invoice = false,
): void {
  const runner = manager.queryRunner;
  const rows = ids.map(id => ({ workspaceId, id, depth: runner ? depthOf(runner) : 0, invoice }));
  if (runner?.isTransactionActive) {
    pendingAssessments.set(runner, [...(pendingAssessments.get(runner) ?? []), ...rows]);
    return;
  }
  assessor?.(rows);
}
