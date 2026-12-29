import type { EntityManager } from 'typeorm';

/**
 * A habit remembers payees: once its owner marks one of a payee's rows with
 * it, every row of that payee carries it, the past ones at once and the new
 * ones as they arrive (habits/habit-autotag.subscriber.ts). Rows another
 * member keeps private are left alone: the habit's owner cannot read them.
 *
 * Plain SQL over the caller's manager, so it runs inside the transaction that
 * set the tags.
 */

/** A row may carry the habit: anyone's but another member's private one. */
const READABLE_BY_HABIT_OWNER =
  '(tx.is_private = false OR tx.owner_member_id = tg.owner_member_id)';

/**
 * After `viewerMemberId` added `tagIds` to the rows `transactionIds`: the
 * habits among those tags (the viewer's own) remember the rows' payees, and
 * every readable row of those payees gets the habit. Plain tags, and rows
 * without a payee, are left as they are.
 */
export async function rememberHabitPayees(
  manager: EntityManager,
  workspaceId: string,
  viewerMemberId: string | null,
  transactionIds: readonly string[],
  tagIds: readonly string[],
): Promise<void> {
  if (!viewerMemberId || transactionIds.length === 0 || tagIds.length === 0) {
    return;
  }
  const remembered: Array<{ tag_id: string; payee_id: string }> = await manager.query(
    `INSERT INTO habit_payees (workspace_id, tag_id, payee_id)
     SELECT DISTINCT tx.workspace_id, tg.id, tx.payee_id
       FROM transactions tx
       JOIN tags tg ON tg.workspace_id = tx.workspace_id
      WHERE tx.workspace_id = $1
        AND tx.id = ANY($2::uuid[])
        AND tx.payee_id IS NOT NULL
        -- Another member's private row names its payee to nobody else.
        AND (tx.is_private = false OR tx.owner_member_id = $4)
        AND tg.id = ANY($3::uuid[])
        AND tg.kind = 'habit'
        AND tg.owner_member_id = $4
     ON CONFLICT (tag_id, payee_id) DO UPDATE SET tag_id = EXCLUDED.tag_id
     RETURNING tag_id, payee_id`,
    [workspaceId, [...transactionIds], [...tagIds], viewerMemberId],
  );
  if (remembered.length === 0) {
    return;
  }
  await manager.query(
    `INSERT INTO transaction_tags (transaction_id, tag_id)
     SELECT tx.id, tg.id
       FROM transactions tx
       JOIN habit_payees hp ON hp.workspace_id = tx.workspace_id AND hp.payee_id = tx.payee_id
       JOIN tags tg ON tg.id = hp.tag_id
      WHERE tx.workspace_id = $1
        AND hp.tag_id = ANY($2::uuid[])
        AND hp.payee_id = ANY($3::uuid[])
        AND ${READABLE_BY_HABIT_OWNER}
     ON CONFLICT DO NOTHING`,
    [workspaceId, remembered.map(row => row.tag_id), remembered.map(row => row.payee_id)],
  );
}

/** New or re-pointed rows: the habits that remember their payee, whoever's they are. */
export async function applyRememberedHabits(
  manager: EntityManager,
  transactionIds: readonly string[],
  /** Only these habits; every one that remembers the row when left out. */
  tagIds?: readonly string[],
): Promise<void> {
  if (transactionIds.length === 0 || tagIds?.length === 0) {
    return;
  }
  await manager.query(
    `INSERT INTO transaction_tags (transaction_id, tag_id)
     SELECT tx.id, hp.tag_id
       FROM transactions tx
       JOIN habit_payees hp ON hp.workspace_id = tx.workspace_id AND hp.payee_id = tx.payee_id
       JOIN tags tg ON tg.id = hp.tag_id
      WHERE tx.id = ANY($1::uuid[])
        AND ${READABLE_BY_HABIT_OWNER}
        AND ($2::uuid[] IS NULL OR hp.tag_id = ANY($2::uuid[]))
     ON CONFLICT DO NOTHING`,
    [[...transactionIds], tagIds ? [...tagIds] : null],
  );
}

/**
 * Before payees merge into the first of `payeeIds`: what each row will be new
 * to. The answer, called once the rows moved and the target remembers every
 * habit of the merged payees, gives each row those habits, less the ones its
 * own payee already remembered: a purchase the owner took out of a habit by
 * hand stays out. Reads nothing more when no habit remembers any of them.
 */
export async function habitsAcrossMerge(
  manager: EntityManager,
  workspaceId: string,
  payeeIds: readonly string[],
): Promise<() => Promise<void>> {
  const remembered: Array<{ payee_id: string; tag_id: string }> = await manager.query(
    'SELECT payee_id, tag_id FROM habit_payees WHERE workspace_id = $1 AND payee_id = ANY($2::uuid[])',
    [workspaceId, [...payeeIds]],
  );
  if (remembered.length === 0) {
    return async () => undefined;
  }
  const rows: Array<{ id: string; payee_id: string }> = await manager.query(
    'SELECT id, payee_id FROM transactions WHERE workspace_id = $1 AND payee_id = ANY($2::uuid[])',
    [workspaceId, [...payeeIds]],
  );
  const merged = [...new Set(remembered.map(row => row.tag_id))];
  return async () => {
    for (const payee of payeeIds) {
      const own = new Set(remembered.filter(row => row.payee_id === payee).map(row => row.tag_id));
      const ids = rows.filter(row => row.payee_id === payee).map(row => row.id);
      await applyRememberedHabits(
        manager,
        ids,
        merged.filter(tag => !own.has(tag)),
      );
    }
  };
}

/**
 * "Not this payee": the habit forgets it and comes off the payee's rows. A
 * row marked by hand comes off too; the owner asked for the payee as a whole.
 * Answers what came off, so an undo can put exactly that back.
 */
export async function forgetHabitPayee(
  manager: EntityManager,
  workspaceId: string,
  tagId: string,
  payeeId: string,
): Promise<{ transactionIds: string[]; receiptIds: string[] }> {
  await manager.query(
    'DELETE FROM habit_payees WHERE workspace_id = $1 AND tag_id = $2 AND payee_id = $3',
    [workspaceId, tagId, payeeId],
  );
  const [rows] = await manager.query(
    `DELETE FROM transaction_tags tt
      USING transactions tx
      WHERE tt.transaction_id = tx.id
        AND tx.workspace_id = $1
        AND tt.tag_id = $2
        AND tx.payee_id = $3
      RETURNING tt.transaction_id`,
    [workspaceId, tagId, payeeId],
  );
  // A habit put on a receipt of one of those rows comes off too, or the row
  // would go on counting under the habit through the receipt.
  const [receipts] = await manager.query(
    `DELETE FROM receipt_tags rt
      USING receipts r, transactions tx
      WHERE rt.receipt_id = r.id
        AND r.transaction_id = tx.id
        AND tx.workspace_id = $1
        AND rt.tag_id = $2
        AND tx.payee_id = $3
      RETURNING rt.receipt_id`,
    [workspaceId, tagId, payeeId],
  );
  return {
    transactionIds: rows.map((row: { transaction_id: string }) => row.transaction_id),
    receiptIds: receipts.map((row: { receipt_id: string }) => row.receipt_id),
  };
}

/**
 * Undo of `forgetHabitPayee`: the payee is remembered again and the given rows
 * and receipts get the habit back, as long as they still are this workspace's,
 * of this payee and readable by the habit's owner. A list from elsewhere can
 * mark nothing the owner could not have marked by hand.
 */
export async function restoreHabitPayee(
  manager: EntityManager,
  workspaceId: string,
  tagId: string,
  payeeId: string,
  transactionIds: readonly string[],
  receiptIds: readonly string[],
): Promise<void> {
  await manager.query(
    `INSERT INTO habit_payees (workspace_id, tag_id, payee_id)
     SELECT workspace_id, $2, id FROM payees WHERE workspace_id = $1 AND id = $3
     ON CONFLICT (tag_id, payee_id) DO NOTHING`,
    [workspaceId, tagId, payeeId],
  );
  await manager.query(
    `INSERT INTO transaction_tags (transaction_id, tag_id)
     SELECT tx.id, tg.id
       FROM transactions tx
       JOIN tags tg ON tg.id = $2 AND tg.workspace_id = tx.workspace_id
      WHERE tx.workspace_id = $1
        AND tx.payee_id = $3
        AND tx.id = ANY($4::uuid[])
        AND ${READABLE_BY_HABIT_OWNER}
     ON CONFLICT DO NOTHING`,
    [workspaceId, tagId, payeeId, [...transactionIds]],
  );
  await manager.query(
    `INSERT INTO receipt_tags (receipt_id, tag_id)
     SELECT r.id, tg.id
       FROM receipts r
       JOIN transactions tx ON tx.id = r.transaction_id AND tx.workspace_id = r.workspace_id
       JOIN tags tg ON tg.id = $2 AND tg.workspace_id = tx.workspace_id
      WHERE r.workspace_id = $1
        AND tx.payee_id = $3
        AND r.id = ANY($4::uuid[])
        AND ${READABLE_BY_HABIT_OWNER}
     ON CONFLICT DO NOTHING`,
    [workspaceId, tagId, payeeId, [...receiptIds]],
  );
}
