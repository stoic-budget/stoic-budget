import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A credit card or a loan opened its ledger account under Assets › Cash and
 * bank (#1376). The account is the same row, so its entries stay: only its
 * place and kind change. Safe to run twice.
 */
export class OpenDebtWalletsUnderLiabilities1796251300000 implements MigrationInterface {
  name = 'OpenDebtWalletsUnderLiabilities1796251300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "ledger_accounts" a
         SET "parent_id" = h."id", "account_type" = 'liability', "normal_balance" = 'credit'
        FROM "wallets" w, "ledger_accounts" h
       WHERE a."wallet_id" = w."id"
         AND a."workspace_id" = w."workspace_id"
         AND w."type" IN ('credit_card', 'loan')
         AND h."workspace_id" = a."workspace_id"
         AND h."code" = 'LIABILITIES'
         AND a."account_type" <> 'liability'
    `);
  }

  public async down(): Promise<void> {
    // The accounts stay where the posting rule now puts them.
  }
}
