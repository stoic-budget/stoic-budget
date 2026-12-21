import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A fee booked beside a transfer whose two legs differ by it (500.00 sent,
 * 497.50 received): the fee row points to the leg that was sent, and goes with
 * it. Unpairing the transfer deletes the fee in code.
 */
export class AddTransferFeeOf1796252100000 implements MigrationInterface {
  name = 'AddTransferFeeOf1796252100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "transfer_fee_of_id" uuid
         REFERENCES "transactions"("id") ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_transactions_transfer_fee_of" ON "transactions" ("transfer_fee_of_id")
         WHERE "transfer_fee_of_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_transactions_transfer_fee_of"`);
    await queryRunner.query(
      `ALTER TABLE "transactions" DROP COLUMN IF EXISTS "transfer_fee_of_id"`,
    );
  }
}
