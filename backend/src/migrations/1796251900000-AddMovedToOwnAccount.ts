import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets a person mark money that left for an account of their own which the app
 * does not track (a savings pot at another bank) as "moved to my own account":
 * neither spending nor income. The row is also left out of budgets
 * (`excluded_from_budgets`), which is what every income and spending figure
 * already reads, so no report changes by itself; these two columns only say
 * why, and name the account. Every existing row stays false/NULL. `down` drops
 * the columns; the rows keep being left out of budgets.
 */
export class AddMovedToOwnAccount1796251900000 implements MigrationInterface {
  name = 'AddMovedToOwnAccount1796251900000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "moved_to_own_account" boolean NOT NULL DEFAULT false',
    );
    await queryRunner.query(
      'ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "own_account_name" character varying(120)',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_transactions_moved_to_own_account" ON "transactions" ("workspace_id") WHERE "moved_to_own_account" = true',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_transactions_moved_to_own_account"');
    await queryRunner.query('ALTER TABLE "transactions" DROP COLUMN IF EXISTS "own_account_name"');
    await queryRunner.query(
      'ALTER TABLE "transactions" DROP COLUMN IF EXISTS "moved_to_own_account"',
    );
  }
}
