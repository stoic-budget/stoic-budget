import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Invoices and credit notes remember how their lines were priced. Every existing row is
 * version 1 (what it was issued with, and what it keeps showing); documents made from now on
 * are version 2, which rounds a half cent away from zero. A column with a constant default is
 * a metadata change in Postgres 11+, so no row is rewritten.
 */
export class InvoicePricingVersion1796240000000 implements MigrationInterface {
  name = 'InvoicePricingVersion1796240000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "pricing_version" smallint NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "credit_notes" ADD COLUMN IF NOT EXISTS "pricing_version" smallint NOT NULL DEFAULT 1`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "credit_notes" DROP COLUMN IF EXISTS "pricing_version"`);
    await queryRunner.query(`ALTER TABLE "invoices" DROP COLUMN IF EXISTS "pricing_version"`);
  }
}
