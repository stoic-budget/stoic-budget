import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Marks the history entries this migration wrote, so `down` finds exactly them. */
const BACKFILL = 'FileOldRepaymentsUnderExpense1796251800000';

/**
 * Money paid back for part of an expense, linked before linking filed it under
 * the expense (see `categoryForRepayment`): filed now the same way. Only a
 * repayment with no category or a non-expense one moves; it takes the expense's
 * category, or none when the expense has none. A full repayment is paired and
 * counts nowhere, so it is left alone; so is a pair whose rows were edited to
 * another type since (linking takes only income paying back an expense).
 *
 * Each move writes the history entry linking writes (`categorySetByReimbursement`
 * with the category before and after), so unlinking such a repayment later puts
 * its old category back, and `down` restores it from the same entries.
 */
export class FileOldRepaymentsUnderExpense1796251800000 implements MigrationInterface {
  name = BACKFILL;

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `
      WITH candidates AS (
        SELECT repayment.id,
               repayment.workspace_id,
               repayment.category_id AS before_category,
               repayment.category_source AS before_source,
               repayment.category_reason AS before_reason,
               expense.id AS expense_id,
               expense.category_id AS after_category
          FROM transactions repayment
          JOIN transactions expense
            ON expense.id = repayment.reimbursement_of_id
           AND expense.workspace_id = repayment.workspace_id
          LEFT JOIN categories current_category ON current_category.id = repayment.category_id
         WHERE repayment.reimbursement_of_id IS NOT NULL
           AND repayment.transaction_type = 'income'
           AND expense.transaction_type = 'expense'
           AND repayment.transfer_pair_id IS NULL
           AND repayment.category_id IS DISTINCT FROM expense.category_id
           AND (current_category.id IS NULL OR current_category.type <> 'expense')
      ),
      moved AS (
        UPDATE transactions t
           SET category_id = c.after_category,
               category_source = CASE WHEN c.after_category IS NULL THEN NULL ELSE 'manual' END,
               category_reason = NULL
          FROM candidates c
         WHERE t.id = c.id
        RETURNING c.*
      )
      INSERT INTO audit_events
        (workspace_id, actor_type, actor_id, actor_label, entity_type, entity_id, action, diff, meta, is_undoable)
      SELECT workspace_id, 'system', NULL, 'System', 'transaction', id, 'update',
             jsonb_build_object(
               'before', jsonb_build_object(
                 'categoryId', before_category,
                 'categorySource', before_source,
                 'categoryReason', before_reason
               ),
               'after', jsonb_build_object(
                 'categoryId', after_category,
                 'categorySource', CASE WHEN after_category IS NULL THEN NULL ELSE 'manual' END
               )
             ),
             jsonb_build_object(
               'updatedFields', jsonb_build_array('categoryId'),
               'categorySetByReimbursement', true,
               'reimbursementOf', expense_id,
               'backfill', $1::text
             ),
             true
        FROM moved
      `,
      [BACKFILL],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Back only where the repayment still has the category this set, is still
    // linked to the same expense and its old category still exists.
    await queryRunner.query(
      `
      UPDATE transactions t
         SET category_id = (e.diff -> 'before' ->> 'categoryId')::uuid,
             category_source = e.diff -> 'before' ->> 'categorySource',
             category_reason = e.diff -> 'before' ->> 'categoryReason'
        FROM audit_events e
       WHERE e.meta ->> 'backfill' = $1
         AND e.entity_type = 'transaction'
         AND t.id = e.entity_id
         AND t.workspace_id = e.workspace_id
         AND t.reimbursement_of_id::text = e.meta ->> 'reimbursementOf'
         AND t.category_id IS NOT DISTINCT FROM (e.diff -> 'after' ->> 'categoryId')::uuid
         AND (
           e.diff -> 'before' ->> 'categoryId' IS NULL
           OR EXISTS (
             SELECT 1 FROM categories c
              WHERE c.id = (e.diff -> 'before' ->> 'categoryId')::uuid
                AND c.workspace_id = t.workspace_id
           )
         )
      `,
      [BACKFILL],
    );
    await queryRunner.query(`DELETE FROM audit_events WHERE meta ->> 'backfill' = $1`, [BACKFILL]);
  }
}
