import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `transactions.amount_foreign` has never said which currency it is in. A new nullable column
 * records it from now on: statement parsers that name the foreign currency (Fio, the Czech
 * Raiffeisenbank and UniCredit, Hapoalim) fill it, and so does an edit that names one.
 *
 * Existing rows stay NULL: nothing is guessed or back-filled, and every reader treats NULL as
 * "unknown" (never the row's currency or the workspace's).
 *
 * Locking: a nullable column without a default is a catalog-only change in Postgres; no row is
 * rewritten and the ACCESS EXCLUSIVE lock is held for milliseconds (it waits behind running
 * queries on the table, so a long transaction on `transactions` delays it). Repeatable
 * (IF NOT EXISTS / IF EXISTS).
 *
 * Down drops the column and with it the recorded currencies.
 */
export class AddAmountForeignCurrency1796250300000 implements MigrationInterface {
  name = 'AddAmountForeignCurrency1796250300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "amount_foreign_currency" varchar(10)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "transactions" DROP COLUMN IF EXISTS "amount_foreign_currency"`,
    );
  }
}
