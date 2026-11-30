import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A leg of a transfer between own accounts is booked against the transfers
 * account, not its category (#1115). Whether a row is such a leg now decides
 * its entry, so `transfer_pair_id` and `transfer_pair_kind` join the
 * dirty-marking fingerprint of `ledger_mark_transaction_dirty` (as
 * `is_pending` did in 1789080000000): pairing a booked row, unlinking it or
 * changing the pair's kind queues it, and the posting worker books the change
 * as a reversal pair. The trigger calls the function by name.
 *
 * The legs already booked are queued once, so the next sync moves them off
 * their category accounts. Safe to run twice.
 */
export class LedgerDirtyOnTransferPair1789541150000 implements MigrationInterface {
  name = 'LedgerDirtyOnTransferPair1789541150000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(markDirtyFunction(true));
    await queryRunner.query(`
      UPDATE "transactions"
         SET "ledger_dirty" = true, "ledger_error" = NULL, "ledger_attempted_at" = NULL
       WHERE "transfer_pair_id" IS NOT NULL
         AND coalesce("transfer_pair_kind", 'transfer') = 'transfer'
         AND NOT "ledger_dirty"
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(markDirtyFunction(false));
  }
}

/** The function of 1789080000000-AddTransactionIsPending, with or without the pair columns. */
function markDirtyFunction(withPair: boolean): string {
  const pair = (row: 'NEW' | 'OLD') =>
    withPair ? `, ${row}."transfer_pair_id", ${row}."transfer_pair_kind"` : '';
  return `
      CREATE OR REPLACE FUNCTION "ledger_mark_transaction_dirty"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'INSERT'
           OR (NEW."workspace_id", NEW."transaction_type", NEW."amount", NEW."debit", NEW."credit",
               NEW."currency", NEW."transaction_date", NEW."tax_amount", NEW."tax_reverse_charge",
               NEW."tax_notional_amount", NEW."is_duplicate", NEW."crypto_wallet_id",
               NEW."category_id", NEW."branch_id", NEW."statement_id", NEW."wallet_id",
               NEW."is_verified", NEW."is_pending"${pair('NEW')})
              IS DISTINCT FROM
              (OLD."workspace_id", OLD."transaction_type", OLD."amount", OLD."debit", OLD."credit",
               OLD."currency", OLD."transaction_date", OLD."tax_amount", OLD."tax_reverse_charge",
               OLD."tax_notional_amount", OLD."is_duplicate", OLD."crypto_wallet_id",
               OLD."category_id", OLD."branch_id", OLD."statement_id", OLD."wallet_id",
               OLD."is_verified", OLD."is_pending"${pair('OLD')})
        THEN
          NEW."ledger_dirty" := true;
          NEW."ledger_error" := NULL;
          NEW."ledger_attempted_at" := NULL;
        END IF;
        RETURN NEW;
      END;
      $$
    `;
}
