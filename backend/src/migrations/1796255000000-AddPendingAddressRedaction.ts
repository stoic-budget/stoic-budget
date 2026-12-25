import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Where a deleted account's old address waits until it has left the audit trail, so a
 * redaction cut off midway can be finished (#1877).
 */
export class AddPendingAddressRedaction1796255000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "pending_redaction_address" character varying',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "users" DROP COLUMN IF EXISTS "pending_redaction_address"',
    );
  }
}
