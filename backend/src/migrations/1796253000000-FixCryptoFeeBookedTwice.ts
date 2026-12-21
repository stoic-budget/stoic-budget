import type { MigrationInterface, QueryRunner } from 'typeorm';

const NAME = 'FixCryptoFeeBookedTwice1796253000000';
/** One sync writes a transaction's rows back to back; rows further apart come from two syncs. */
const APART = '1 minute';
/** Follows the row by itself: a deleted row's entry is reversed by the ledger sync. */
const FOLLOWS_ITSELF = ['journal_entries'];

/**
 * Takes out network fees that were booked twice.
 *
 * Before `crypto_leg` existed, a transaction's native coin leaving was one row
 * with the fee added in ("Sent 0.0026 ETH" for 0.0022 sent and 0.0004 of gas; a
 * contract call that moved no coin was "Sent 0.0004 ETH", nothing but gas).
 * `AddCryptoLegAndFee` labelled those rows `value`, so for a transaction whose
 * fee the sync keeps apart (a swap, a call without coins) the next sync found no
 * `fee` row and wrote one: the fee was in both.
 *
 * Each such transaction becomes what today's sync writes for it, so the next
 * sync finds every row in place and adds nothing:
 * - the old row is more than the fee: the fee comes out of it, and the fee row
 *   stays (one without a price gets the part that came out);
 * - the old row is the fee and nothing else: the two are one. The older becomes
 *   the fee row and the newer is deleted, the other way round when a person
 *   linked something to the newer (a tag, a file, a comment, a bill).
 *
 * An old row is told by its text. Today's code writes "Swapped …" for a coin
 * that left in a swap and "Sent … (fee …)" for one whose fee is folded in; the
 * bare "Sent <amount> <coin>" beside a fee row it writes only for a transaction
 * that sent two coins out and took none in; such a one cannot be told from an
 * old row and is left alone, unless both rows are the same amount. The fee row
 * must also have come from a later sync. Left alone too: rows someone split, flagged,
 * linked to another account's row, took out of budgets on one side, or edited
 * the text of; two rows with different categories picked by hand, or with
 * something linked to each; past versions of a workspace.
 *
 * What changes is kept in `transaction_data_fixes`: a changed row's previous
 * values, a deleted row whole. `down` puts both back.
 */
export class FixCryptoFeeBookedTwice1796253000000 implements MigrationInterface {
  name = NAME;

  public async up(queryRunner: QueryRunner): Promise<void> {
    // The log now holds whole rows, so it goes with the workspace.
    await queryRunner.query(`
      ALTER TABLE "transaction_data_fixes"
        ADD COLUMN IF NOT EXISTS "workspace_id" uuid REFERENCES "workspaces"("id") ON DELETE CASCADE
    `);
    await this.findDoubled(queryRunner);
    await this.chooseDeleted(queryRunner);
    await this.log(queryRunner);

    // The old row is more than the fee: the fee comes out of it.
    await queryRunner.query(`
      UPDATE transactions f
         SET amount = d.fee_fiat, debit = d.fee_fiat, currency = d.currency,
             payment_purpose = d.fee_text
        FROM crypto_fee_twice d
       WHERE f.id = d.fee_id AND d.sent > 0 AND f.amount IS NULL
    `);
    await queryRunner.query(`
      UPDATE transactions v
         SET crypto_amount = d.sent,
             amount = v.amount - d.fee_fiat,
             debit = v.debit - d.fee_fiat,
             payment_purpose = 'Sent ' || trim_scale(d.sent) || ' ' || v.crypto_asset
        FROM crypto_fee_twice d
       WHERE v.id = d.value_id AND d.sent > 0
    `);

    // The old row is the fee: one row stays, with what only the other one knew.
    await queryRunner.query(`
      UPDATE transactions kept
         SET amount = COALESCE(kept.amount, gone.amount),
             debit = COALESCE(kept.debit, gone.debit),
             currency = CASE WHEN kept.amount IS NULL THEN gone.currency ELSE kept.currency END,
             category_id = CASE WHEN c.take THEN gone.category_id ELSE kept.category_id END,
             category_source = CASE WHEN c.take THEN gone.category_source ELSE kept.category_source END,
             category_reason = CASE WHEN c.take THEN gone.category_reason ELSE kept.category_reason END,
             counts_as_flow = kept.counts_as_flow OR gone.counts_as_flow
        FROM crypto_fee_twice d
        JOIN transactions gone ON gone.id = d.gone_id
        JOIN transactions k ON k.id = d.kept_id
        CROSS JOIN LATERAL (
          SELECT gone.category_id IS NOT NULL
                 AND (k.category_id IS NULL
                      OR (gone.category_source = 'manual' AND k.category_source IS DISTINCT FROM 'manual'))
                 AS take
        ) c
       WHERE kept.id = d.kept_id
    `);
    await queryRunner.query(
      'DELETE FROM transactions t USING crypto_fee_twice d WHERE t.id = d.gone_id',
    );
    await queryRunner.query(`
      UPDATE transactions kept SET crypto_leg = 'fee', payment_purpose = d.fee_text
        FROM crypto_fee_twice d WHERE kept.id = d.kept_id
    `);
    await queryRunner.query('DROP TABLE crypto_fee_twice');
  }

  /** `sent` is what is left of the old row without the fee; `fee_fiat` its share of the money. */
  private async findDoubled(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TEMP TABLE crypto_fee_twice AS
      SELECT v.id AS value_id, f.id AS fee_id, v.workspace_id, v.currency,
             v.crypto_amount - f.crypto_amount AS sent,
             ROUND(v.amount * f.crypto_amount / v.crypto_amount,
                   GREATEST(2, scale(trim_scale(v.amount)))) AS fee_fiat,
             'Network fee ' || trim_scale(f.crypto_amount) || ' ' || f.crypto_asset AS fee_text,
             btrim(COALESCE(v.comments, '')) <> '' AS value_linked,
             btrim(COALESCE(f.comments, '')) <> '' AS fee_linked,
             NULL::uuid AS gone_id, NULL::uuid AS kept_id
        FROM transactions v
        JOIN transactions f
          ON f.workspace_id = v.workspace_id AND f.crypto_wallet_id = v.crypto_wallet_id
         AND f.crypto_tx_hash = v.crypto_tx_hash AND f.crypto_asset = v.crypto_asset
         AND f.transaction_type = v.transaction_type AND f.crypto_leg = 'fee'
        JOIN crypto_wallets w
          ON w.id = v.crypto_wallet_id AND w.workspace_id = v.workspace_id AND w.kind = 'onchain'
        JOIN workspaces ws ON ws.id = v.workspace_id AND ws.kind = 'standard'
       WHERE v.transaction_type = 'expense' AND v.crypto_leg = 'value'
         AND v.crypto_fee_amount IS NULL AND v.amount IS NOT NULL
         AND v.payment_purpose = 'Sent ' || trim_scale(v.crypto_amount) || ' ' || v.crypto_asset
         AND f.crypto_amount > 0 AND v.crypto_amount >= f.crypto_amount
         AND f.created_at - v.created_at > interval '${APART}'
         AND NOT v.is_duplicate AND NOT f.is_duplicate
         AND v.split_group_id IS NULL AND f.split_group_id IS NULL
         AND v.excluded_from_budgets = f.excluded_from_budgets
         AND f.transfer_pair_id IS NULL
         AND CASE WHEN v.crypto_amount = f.crypto_amount
             THEN v.transfer_pair_id IS NULL
              AND (v.category_source IS DISTINCT FROM 'manual' OR f.category_source IS DISTINCT FROM 'manual'
                   OR v.category_id IS NOT DISTINCT FROM f.category_id)
             ELSE v.tax_amount IS NULL
              -- Linked to nothing but the other side of the same swap.
              AND (v.transfer_pair_id IS NULL OR EXISTS (
                SELECT 1 FROM transactions o
                 WHERE o.workspace_id = v.workspace_id AND o.transfer_pair_id = v.transfer_pair_id
                   AND o.id <> v.id AND o.crypto_wallet_id = v.crypto_wallet_id
                   AND o.crypto_tx_hash = v.crypto_tx_hash))
              -- Two coins out and none in reads the same today.
              AND (EXISTS (
                     SELECT 1 FROM transactions o
                      WHERE o.workspace_id = v.workspace_id AND o.crypto_wallet_id = v.crypto_wallet_id
                        AND o.crypto_tx_hash = v.crypto_tx_hash AND o.transaction_type = 'income')
                   OR NOT EXISTS (
                     SELECT 1 FROM transactions o
                      WHERE o.workspace_id = v.workspace_id AND o.crypto_wallet_id = v.crypto_wallet_id
                        AND o.crypto_tx_hash = v.crypto_tx_hash AND o.transaction_type = 'expense'
                        AND o.id NOT IN (v.id, f.id)))
             END
    `);
  }

  /** Of two rows that are the same fee, the one nothing points at goes; the newer first. */
  private async chooseDeleted(queryRunner: QueryRunner): Promise<void> {
    const links: Array<{ child: string; col: string }> = await queryRunner.query(`
      SELECT c.conrelid::regclass::text AS child, quote_ident(a.attname) AS col
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       WHERE c.contype = 'f' AND c.confrelid = 'transactions'::regclass
    `);
    for (const { child, col } of links.filter(link => !FOLLOWS_ITSELF.includes(link.child))) {
      await queryRunner.query(`
        UPDATE crypto_fee_twice d
           SET value_linked = d.value_linked OR EXISTS (SELECT 1 FROM ${child} x WHERE x.${col} = d.value_id),
               fee_linked = d.fee_linked OR EXISTS (SELECT 1 FROM ${child} x WHERE x.${col} = d.fee_id)
         WHERE d.sent = 0
      `);
    }
    await queryRunner.query(
      'DELETE FROM crypto_fee_twice WHERE sent = 0 AND value_linked AND fee_linked',
    );
    await queryRunner.query(`
      UPDATE crypto_fee_twice
         SET gone_id = CASE WHEN fee_linked THEN value_id ELSE fee_id END,
             kept_id = CASE WHEN fee_linked THEN fee_id ELSE value_id END
       WHERE sent = 0
    `);
  }

  private async log(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `
      INSERT INTO transaction_data_fixes (migration, workspace_id, transaction_id, previous)
      SELECT $1, t.workspace_id, t.id, jsonb_build_object('deleted', to_jsonb(t))
        FROM crypto_fee_twice d JOIN transactions t ON t.id = d.gone_id
      `,
      [NAME],
    );
    await queryRunner.query(
      `
      INSERT INTO transaction_data_fixes (migration, workspace_id, transaction_id, previous)
      SELECT $1, t.workspace_id, t.id, jsonb_build_object(
               'crypto_leg', t.crypto_leg, 'crypto_amount', t.crypto_amount,
               'amount', t.amount, 'debit', t.debit, 'currency', t.currency,
               'payment_purpose', t.payment_purpose, 'category_id', t.category_id,
               'category_source', t.category_source, 'category_reason', t.category_reason,
               'counts_as_flow', t.counts_as_flow)
        FROM crypto_fee_twice d
        JOIN transactions t
          ON t.id = d.kept_id
          OR (d.sent > 0 AND (t.id = d.value_id OR (t.id = d.fee_id AND t.amount IS NULL)))
      `,
      [NAME],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The changed rows first: the row that became the fee frees its place in the unique key.
    await queryRunner.query(
      `
      UPDATE transactions t
         SET crypto_leg = p.crypto_leg, crypto_amount = p.crypto_amount,
             amount = p.amount, debit = p.debit, currency = p.currency,
             payment_purpose = p.payment_purpose,
             category_id = (SELECT c.id FROM categories c WHERE c.id = p.category_id),
             category_source = p.category_source, category_reason = p.category_reason,
             counts_as_flow = p.counts_as_flow
        FROM transaction_data_fixes x
        CROSS JOIN LATERAL jsonb_populate_record(NULL::transactions, x.previous) p
       WHERE x.migration = $1 AND NOT x.previous ? 'deleted'
         AND t.id = x.transaction_id AND t.workspace_id = x.workspace_id
      `,
      [NAME],
    );
    // A deleted row comes back without what has been removed since (a category, a payee), and
    // not at all when its wallet has been.
    const parents: Array<{ col: string; parent: string }> = await queryRunner.query(`
      SELECT a.attname AS col, c.confrelid::regclass::text AS parent
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       WHERE c.contype = 'f' AND c.conrelid = 'transactions'::regclass
    `);
    for (const { col, parent } of parents) {
      await queryRunner.query(
        `
        UPDATE transaction_data_fixes x
           SET previous = jsonb_set(x.previous, ARRAY['deleted', $2::text], 'null')
         WHERE x.migration = $1 AND x.previous -> 'deleted' ->> $2::text IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM ${parent} p WHERE p.id::text = x.previous -> 'deleted' ->> $2::text)
        `,
        [NAME, col],
      );
    }
    // As a restore does: the row keeps the time it was confirmed at, or that it has none.
    await queryRunner.query(`SELECT set_config('app.restoring', 'on', true)`);
    await queryRunner.query(
      `
      INSERT INTO transactions
      SELECT p.* FROM transaction_data_fixes x
       CROSS JOIN LATERAL jsonb_populate_record(NULL::transactions, x.previous -> 'deleted') p
       WHERE x.migration = $1 AND x.previous ? 'deleted' AND p.crypto_wallet_id IS NOT NULL
      ON CONFLICT DO NOTHING
      `,
      [NAME],
    );
    await queryRunner.query(`SELECT set_config('app.restoring', '', true)`);
    await queryRunner.query('DELETE FROM transaction_data_fixes WHERE migration = $1', [NAME]);
    await queryRunner.query(
      'ALTER TABLE "transaction_data_fixes" DROP COLUMN IF EXISTS "workspace_id"',
    );
  }
}
