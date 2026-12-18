import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A manual expense or receipt scan on an account that has bank statements was
 * booked to a second cash account of the wallet, beside the one its statement
 * rows go to (#1375). The posting rule now books it with the statement rows;
 * this queues those rows so the next sync books them there.
 * Data only, and safe to run twice.
 */
export class RequeueOwnEntriesOnBankAccounts1796251200000 implements MigrationInterface {
  name = 'RequeueOwnEntriesOnBankAccounts1796251200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "transactions" t
         SET "ledger_dirty" = true, "ledger_error" = NULL, "ledger_attempted_at" = NULL
        FROM "statements" s
       WHERE s."id" = t."statement_id"
         AND s."workspace_id" = t."workspace_id"
         AND t."wallet_id" IS NOT NULL
         AND s."parsing_details"->>'detectedBy' IN ('manual-expense', 'receipt-scan', 'sms')
         AND EXISTS (
           SELECT 1 FROM "statements" bs
            WHERE bs."wallet_id" = t."wallet_id" AND bs."workspace_id" = t."workspace_id"
              AND bs."deleted_at" IS NULL
              AND coalesce(bs."parsing_details"->>'detectedBy', '') NOT IN ('manual-expense', 'receipt-scan', 'sms')
         )
    `);
  }

  public async down(): Promise<void> {
    // Nothing to undo: the rows are only queued for the ledger again.
  }
}
