import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The columns of a statement that decide where (and whether) its rows are booked. */
const BOOKING_COLUMNS = (row: 'NEW' | 'OLD', hold: boolean): string =>
  [
    `${row}."deleted_at"`,
    `${row}."bank_name"`,
    `${row}."account_number"`,
    `${row}."currency"`,
    `${row}."balance_start"`,
    `${row}."statement_date_from"`,
    // As text: on a fresh database the enum value is added earlier in the same transaction.
    ...(hold ? [`(${row}."status"::text = 'needs_review')`] : []),
  ].join(', ');

const trigger = (hold: boolean): string => `
  CREATE TRIGGER "TRG_statements_ledger_dirty"
    AFTER UPDATE ON "statements"
    FOR EACH ROW
    WHEN ((${BOOKING_COLUMNS('NEW', hold)}) IS DISTINCT FROM (${BOOKING_COLUMNS('OLD', hold)}))
    EXECUTE FUNCTION "ledger_mark_statement_dirty"()
`;

/**
 * Rows of a statement held as possibly misread (`needs_review`) count nowhere
 * until its discrepancy is confirmed (#1770), and the ledger leaves them out too.
 * The statements trigger now queues a statement's rows again when the hold
 * starts or ends (not on every status change: an import passes through several),
 * and the rows of statements held now are queued once, so rows confirmed on a
 * held statement before this are taken out of the ledger at the next sync.
 * Safe to run twice.
 */
export class LedgerLeavesHeldStatementsOut1796255000000 implements MigrationInterface {
  name = 'LedgerLeavesHeldStatementsOut1796255000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER IF EXISTS "TRG_statements_ledger_dirty" ON "statements"`);
    await queryRunner.query(trigger(true));
    await queryRunner.query(`
      UPDATE "transactions" t
         SET "ledger_dirty" = true, "ledger_error" = NULL, "ledger_attempted_at" = NULL
        FROM "statements" s
       WHERE s."id" = t."statement_id"
         AND s."workspace_id" = t."workspace_id"
         AND s."status"::text = 'needs_review'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER IF EXISTS "TRG_statements_ledger_dirty" ON "statements"`);
    await queryRunner.query(trigger(false));
  }
}
