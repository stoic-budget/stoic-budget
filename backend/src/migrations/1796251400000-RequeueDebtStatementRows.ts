import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A card or a loan whose rows come from bank statements kept its statement cash account under
 * Assets › Cash and bank (#1376). The posting rule now opens it under Liabilities; this queues
 * those statements' rows so the next sync books them and moves the account. Data only, and
 * safe to run twice.
 */
export class RequeueDebtStatementRows1796251400000 implements MigrationInterface {
  name = 'RequeueDebtStatementRows1796251400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "transactions" t
         SET "ledger_dirty" = true, "ledger_error" = NULL, "ledger_attempted_at" = NULL
        FROM "statements" s
        JOIN "wallets" w ON w."id" = s."wallet_id" AND w."workspace_id" = s."workspace_id"
       WHERE s."id" = t."statement_id"
         AND s."workspace_id" = t."workspace_id"
         AND w."type" IN ('credit_card', 'loan')
    `);
  }

  public async down(): Promise<void> {
    // Nothing to undo: the rows are only queued for the ledger again.
  }
}
