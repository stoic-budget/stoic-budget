import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The movements a sync or an import could not book for want of an exchange rate. */
export class AddCryptoAwaitingRate1796250500000 implements MigrationInterface {
  name = 'AddCryptoAwaitingRate1796250500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "crypto_wallets" ADD COLUMN IF NOT EXISTS "awaiting_rate" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "crypto_wallets" DROP COLUMN IF EXISTS "awaiting_rate"`);
  }
}
