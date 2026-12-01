import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * When a row was confirmed (#669): a row approved after its period's VAT
 * return was filed is in neither that filed return nor the next period's, so
 * the filed return has to be able to find it.
 *
 * Rows are confirmed on many paths (Review, bulk update and PATCH, receipt
 * approval, imports and bank sync that book rows confirmed, the trigger that
 * confirms a transfer mirror with its row), so the database keeps the time
 * itself: a row becoming confirmed gets the time, a row going back to
 * unconfirmed loses it. An insert keeps a time it is given and otherwise
 * takes the time when it is born confirmed. A restore (a backup, an opened
 * workspace version) sets `app.restoring` for its transaction and inserts
 * each row with the time it had, NULL included, so the copy of a row
 * confirmed before #669 stays "before any filing".
 * Every other update keeps the time the row has: an ORM save of an entity
 * loaded before the stamp would otherwise write its stale value back. The
 * time is `clock_timestamp()`, the moment of the confirm: `now()` is when the
 * transaction began, which may be before a filing the confirm comes after.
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
          -- A restore brings the row's own time, NULL included (confirmed before #669).
          IF coalesce(current_setting('app.restoring', true), '') <> 'on' THEN
            NEW."verified_at" := coalesce(NEW."verified_at", clock_timestamp());
          END IF;
        ELSIF NOT OLD."is_verified" THEN
          NEW."verified_at" := clock_timestamp();
        ELSE
          NEW."verified_at" := OLD."verified_at";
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
        BEFORE INSERT OR UPDATE ON "transactions"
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
