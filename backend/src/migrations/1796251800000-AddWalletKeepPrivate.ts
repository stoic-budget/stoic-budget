import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets the owner of an account keep what is booked to it private: a new row
 * of that account is born hidden from the other members, exactly as if its
 * owner had pressed "Hide from the others" on it. Every existing account stays
 * false and no existing row changes, so nothing is hidden or shown by this
 * migration. `down` drops the flag only: rows already hidden stay hidden.
 */
export class AddWalletKeepPrivate1796251800000 implements MigrationInterface {
  name = 'AddWalletKeepPrivate1796251800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "wallets" ADD COLUMN IF NOT EXISTS "keep_private" boolean NOT NULL DEFAULT false',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "wallets" DROP COLUMN IF EXISTS "keep_private"');
  }
}
