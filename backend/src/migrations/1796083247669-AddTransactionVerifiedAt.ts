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
 *
 * `return_changed_at` is the same for the other ways a confirmed row can
 * reach a filed period after filing: the time its date, tax, currency,
 * category or a flag the return's selection reads (duplicate, pending,
 * transfer pair, statement, loan interest) last changed, set by the same
 * trigger, kept on every other update and through a restore, NULL on a new
 * row (a confirm is `verified_at`'s). A statement brought back from the trash
 * brings its rows back into the return, so it stamps them too: the trigger
 * accepts an explicit later time, never an earlier one (a stale ORM save).
 */
export class AddTransactionVerifiedAt1796083247669 implements MigrationInterface {
  name = 'AddTransactionVerifiedAt1796083247669';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "verified_at" timestamptz NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "return_changed_at" timestamptz NULL`,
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
        IF TG_OP = 'INSERT' THEN
          IF coalesce(current_setting('app.restoring', true), '') <> 'on' THEN
            NEW."return_changed_at" := NULL;
          END IF;
        ELSIF (NEW."transaction_date", NEW."tax_amount", NEW."tax_notional_amount",
               NEW."tax_net_amount", NEW."tax_reverse_charge", NEW."currency",
               NEW."transaction_type", NEW."category_id", NEW."private_category_id",
               NEW."is_private", NEW."is_duplicate", NEW."is_pending", NEW."transfer_pair_id",
               NEW."statement_id", NEW."loan_interest_of_id")
          IS DISTINCT FROM
              (OLD."transaction_date", OLD."tax_amount", OLD."tax_notional_amount",
               OLD."tax_net_amount", OLD."tax_reverse_charge", OLD."currency",
               OLD."transaction_type", OLD."category_id", OLD."private_category_id",
               OLD."is_private", OLD."is_duplicate", OLD."is_pending", OLD."transfer_pair_id",
               OLD."statement_id", OLD."loan_interest_of_id") THEN
          NEW."return_changed_at" := clock_timestamp();
        ELSIF NEW."return_changed_at" IS NULL
          OR NEW."return_changed_at" <= coalesce(OLD."return_changed_at", '-infinity') THEN
          NEW."return_changed_at" := OLD."return_changed_at";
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
    // The restore trigger finds a statement's rows by it: without it, a workspace scan.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_transactions_workspace_statement" ON "transactions" ("workspace_id", "statement_id")`,
    );
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "statements_restored_rows_changed"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE "transactions" SET "return_changed_at" = clock_timestamp()
         WHERE "workspace_id" = NEW."workspace_id" AND "statement_id" = NEW."id";
        RETURN NULL;
      END;
      $$
    `);
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "statements_restored_rows_changed" ON "statements"`,
    );
    await queryRunner.query(`
      CREATE TRIGGER "statements_restored_rows_changed"
        AFTER UPDATE OF "deleted_at" ON "statements"
        FOR EACH ROW
        WHEN (OLD."deleted_at" IS NOT NULL AND NEW."deleted_at" IS NULL)
        EXECUTE FUNCTION "statements_restored_rows_changed"()
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "statements_restored_rows_changed" ON "statements"`,
    );
    await queryRunner.query(`DROP FUNCTION IF EXISTS "statements_restored_rows_changed"()`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_transactions_workspace_statement"`);
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "transactions_stamp_verified_at" ON "transactions"`,
    );
    await queryRunner.query(`DROP FUNCTION IF EXISTS "transactions_stamp_verified_at"()`);
    await queryRunner.query(`ALTER TABLE "transactions" DROP COLUMN IF EXISTS "verified_at"`);
    await queryRunner.query(`ALTER TABLE "transactions" DROP COLUMN IF EXISTS "return_changed_at"`);
  }
}
