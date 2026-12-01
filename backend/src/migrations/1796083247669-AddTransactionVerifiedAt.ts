import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * When a row was confirmed (#669): a row approved after its period's VAT
 * return was filed is in neither that filed return nor the next period's, so
 * the filed return has to be able to find it.
 *
 * Rows are confirmed on many paths (Review, bulk update and PATCH, receipt
 * approval, imports and bank sync that book rows confirmed, the trigger that
 * confirms a transfer mirror with its row), so the database keeps the time
 * itself: a row becoming confirmed gets `now()`, a row going back to
 * unconfirmed loses it. An insert keeps a time it is given (a restored backup
 * carries its own) and otherwise takes `now()` when it is born confirmed.
 *
 * Rows confirmed before this migration keep NULL: confirmed before any
 * filing, as far as anyone can tell now.
 */
export class AddTransactionVerifiedAt1796083247669 implements MigrationInterface {
  name = 'AddTransactionVerifiedAt1796083247669';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "verified_at" timestamptz NULL`,
    );
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "transactions_stamp_verified_at"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF NOT NEW."is_verified" THEN
          NEW."verified_at" := NULL;
        ELSIF TG_OP = 'INSERT' THEN
          NEW."verified_at" := coalesce(NEW."verified_at", now());
        ELSIF NOT OLD."is_verified" THEN
          NEW."verified_at" := now();
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "transactions_stamp_verified_at" ON "transactions"`,
    );
    await queryRunner.query(`
      CREATE TRIGGER "transactions_stamp_verified_at"
        BEFORE INSERT OR UPDATE OF "is_verified" ON "transactions"
        FOR EACH ROW EXECUTE FUNCTION "transactions_stamp_verified_at"()
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "transactions_stamp_verified_at" ON "transactions"`,
    );
    await queryRunner.query(`DROP FUNCTION IF EXISTS "transactions_stamp_verified_at"()`);
    await queryRunner.query(`ALTER TABLE "transactions" DROP COLUMN IF EXISTS "verified_at"`);
  }
}
