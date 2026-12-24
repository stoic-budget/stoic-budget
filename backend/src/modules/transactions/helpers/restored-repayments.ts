import type { EntityManager } from 'typeorm';
import { currencyCodeOrDefault } from '../../../common/utils/currency.util';
import { countsSomewhere } from '../../owed-to-me/repaid';

type Restored = { id: string; expenseId: string };

/** The expense's cost, what counts against it, and the repayment linked in the restored row's place. */
type Room = { cost: string; repaid: string; keptId: string | null };

/** A currency as every screen reads it: blank is the workspace's own. */
const currencyIn = (alias: string) => `COALESCE(NULLIF(UPPER(TRIM(${alias}.currency)), ''), $3)`;

/**
 * Statements back from the trash: while a repayment of theirs counted nowhere,
 * another one may have been linked to its expense in its place (the same money
 * uploaded again). Counting both would pay the expense back beyond its cost and
 * take its spending below zero, so a restored repayment that does is flagged a
 * copy of the repayment linked meanwhile, as a restore flags any row stored
 * meanwhile that repeats one of its rows; its own copies follow it. Repayments
 * in another currency than the expense are left out of the sum, as the link
 * check leaves out one with no rate.
 *
 * Runs after the restored rows took their places back.
 */
export async function flagRepaymentsOverCost(
  tx: EntityManager,
  workspaceId: string,
  statementIds: readonly string[],
): Promise<void> {
  const restored = (await tx.query(
    `SELECT r.id, r.reimbursement_of_id AS "expenseId" FROM transactions r
      WHERE r.workspace_id = $1 AND r.statement_id = ANY($2::uuid[])
        AND r.reimbursement_of_id IS NOT NULL AND r.is_duplicate = false
      ORDER BY r.transaction_date, r.id`,
    [workspaceId, statementIds],
  )) as Restored[];
  if (restored.length === 0) {
    return;
  }
  const [workspace]: { currency: string | null }[] = await tx.query(
    'SELECT currency FROM workspaces WHERE id = $1',
    [workspaceId],
  );
  const own = currencyCodeOrDefault(workspace?.currency).trim().toUpperCase();
  for (const row of restored) {
    // Both rows held, in the order a link takes them: no link lands between the sum and the flag.
    await tx.query(
      'SELECT id FROM transactions WHERE workspace_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE',
      [workspaceId, [row.id, row.expenseId]],
    );
    const [room] = (await tx.query(
      `SELECT ABS(COALESCE(e.debit, e.amount, 0)) AS cost,
              (SELECT COALESCE(SUM(ABS(COALESCE(r.credit, r.amount, 0))), 0) FROM transactions r
                WHERE r.workspace_id = $1 AND r.reimbursement_of_id = e.id
                  AND ${countsSomewhere('r')} AND ${currencyIn('r')} = ${currencyIn('e')}) AS repaid,
              (SELECT k.id FROM transactions k
                WHERE k.workspace_id = $1 AND k.reimbursement_of_id = e.id AND ${countsSomewhere('k')}
                  AND (k.statement_id IS NULL OR NOT (k.statement_id = ANY($4::uuid[])))
                ORDER BY k.created_at DESC, k.id LIMIT 1) AS "keptId"
         FROM transactions e
         JOIN transactions m ON m.workspace_id = e.workspace_id AND m.id = $5
                            AND m.reimbursement_of_id = e.id AND m.is_duplicate = false
        WHERE e.workspace_id = $1 AND e.id = $2`,
      [workspaceId, row.expenseId, own, statementIds, row.id],
    )) as Room[];
    if (!room?.keptId || Number(room.repaid) <= Number(room.cost) + 0.005) {
      continue;
    }
    await tx.query(
      `UPDATE transactions SET is_duplicate = true, duplicate_of_id = $3,
              duplicate_confidence = NULL, duplicate_match_type = NULL
        WHERE workspace_id = $1 AND id = $2`,
      [workspaceId, row.id, room.keptId],
    );
    await tx.query(
      `UPDATE transactions SET duplicate_of_id = $3
        WHERE workspace_id = $1 AND duplicate_of_id = $2 AND is_duplicate = true AND id <> $3`,
      [workspaceId, row.id, room.keptId],
    );
  }
}
