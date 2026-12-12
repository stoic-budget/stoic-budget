import { isUUID } from 'class-validator';
import type { EntityManager } from 'typeorm';

/**
 * One rule for every reader of a statement's stored totals: rows in more than one currency add
 * up to no total. The stored sums are left as they are; the answer says null.
 */
export const mixedCurrenciesSql = (rows: string): string =>
  `COUNT(DISTINCT UPPER(${rows}.currency)) > 1`;

/** The same rule as a condition on one statement of a query, for its sort and filters. */
export const statementIsMixedSql = (statement: string): string =>
  `EXISTS (
    SELECT 1 FROM transactions mixed
    WHERE mixed.statement_id = ${statement}.id AND mixed.workspace_id = ${statement}.workspace_id
    HAVING ${mixedCurrenciesSql('mixed')}
  )`;

/** Takes the totals off a statement about to be answered. Never save it afterwards. */
export function hideTotals(statement: object): void {
  Object.assign(statement, { totalDebit: null, totalCredit: null });
}

/** `hideTotals` on those of the workspace's `statements` whose rows are in several currencies. */
export async function hideMixedTotals(
  manager: EntityManager,
  workspaceId: string,
  statements: ReadonlyArray<{ id: string }>,
): Promise<void> {
  const asked = [...new Set(statements.map(statement => statement.id))].filter(id => isUUID(id));
  if (asked.length === 0) return;
  const mixed: Array<{ id: string }> = await manager.query(
    `SELECT s.id FROM statements s
     WHERE s.id = ANY($1::uuid[]) AND s.workspace_id = $2 AND ${statementIsMixedSql('s')}`,
    [asked, workspaceId],
  );
  const ids = new Set(mixed.map(row => row.id));
  for (const statement of statements) {
    if (ids.has(statement.id)) hideTotals(statement);
  }
}
