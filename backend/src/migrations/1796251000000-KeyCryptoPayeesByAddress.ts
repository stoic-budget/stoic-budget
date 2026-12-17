import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Synced crypto transfers were keyed to payees by their shortened address
 * (`0xabcd…1234` keyed as "0xabcd 1234") or, when both halves looked like
 * reference numbers, by their purpose ("Sent 0.5 ETH" keyed as "sent eth"). So
 * a poisoned look-alike address shared the real one's payee, and every send of
 * a coin shared another. From now on the key is the network and the whole
 * address (`cryptoPayeeKey`), and an address has a payee only once named.
 *
 * The rows are keyed again. A row keeps its payee when the user chose it
 * (`payee_source`), or when the payee is one the user made their own (renamed,
 * a category or mode, a logo or website) and holds the rows of this one address
 * and nothing else. A payee shared by several addresses is not handed to any of
 * them: that is exactly the look-alike case. Other rows lose the payee, and the
 * payees left without rows that only crypto rows made and nobody touched go.
 *
 * Keep the key expression in step with `crypto-payee-key.ts`.
 */
export class KeyCryptoPayeesByAddress1796251000000 implements MigrationInterface {
  name = 'KeyCryptoPayeesByAddress1796251000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE transactions
         SET payee_key = 'crypto:' || lower(btrim(counterparty_bank)) || ':' ||
             CASE WHEN btrim(counterparty_account) ~* '^(0x[0-9a-f]{40}|(bc|tb)1[0-9a-z]+)$'
                  THEN lower(btrim(counterparty_account))
                  ELSE btrim(counterparty_account) END
       WHERE crypto_wallet_id IS NOT NULL
         AND btrim(coalesce(counterparty_account, '')) <> ''
         AND btrim(coalesce(counterparty_bank, '')) <> ''
    `);

    // Payees that crypto rows made and nobody touched: all their rows are
    // address-keyed and their name is still one of those rows' descriptors.
    await queryRunner.query(`
      CREATE TEMP TABLE crypto_untouched_payees AS
      SELECT p.id FROM payees p
       WHERE p.mode = 'auto' AND p.category_id IS NULL
         AND p.website IS NULL AND p.logo_file IS NULL
         AND EXISTS (SELECT 1 FROM transactions t WHERE t.payee_id = p.id)
         AND NOT EXISTS (
           SELECT 1 FROM transactions t
            WHERE t.payee_id = p.id
              AND (t.payee_key IS NULL OR t.payee_key NOT LIKE 'crypto:%' OR t.payee_source IS NOT NULL))
         AND EXISTS (
           SELECT 1 FROM transactions t
            WHERE t.payee_id = p.id
              AND p.name IN (btrim(t.counterparty_name), left(btrim(t.payment_purpose), 200)))
    `);

    // A payee the user made their own that stands for this one address alone.
    await queryRunner.query(`
      INSERT INTO payee_aliases (workspace_id, payee_key, payee_id)
      SELECT DISTINCT t.workspace_id, t.payee_key, t.payee_id
        FROM transactions t
       WHERE t.payee_key LIKE 'crypto:%' AND t.payee_id IS NOT NULL AND t.payee_source IS NULL
         AND t.payee_id NOT IN (SELECT id FROM crypto_untouched_payees)
         AND NOT EXISTS (
           SELECT 1 FROM transactions o
            WHERE o.payee_id = t.payee_id AND o.payee_key IS DISTINCT FROM t.payee_key)
         AND NOT EXISTS (
           SELECT 1 FROM transactions o
            WHERE o.workspace_id = t.workspace_id AND o.payee_key = t.payee_key
              AND o.payee_source IS NULL AND o.payee_id IS DISTINCT FROM t.payee_id)
      ON CONFLICT DO NOTHING
    `);

    await queryRunner.query(`
      UPDATE transactions t SET payee_id = NULL
       WHERE t.payee_key LIKE 'crypto:%' AND t.payee_source IS NULL AND t.payee_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM payee_aliases a
            WHERE a.workspace_id = t.workspace_id AND a.payee_key = t.payee_key)
    `);

    // Aliases go with the payee (ON DELETE CASCADE). One a subscription, a
    // habit or a rule names is kept.
    await queryRunner.query(`
      DELETE FROM payees p
       WHERE p.id IN (SELECT id FROM crypto_untouched_payees)
         AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.payee_id = p.id)
         AND NOT EXISTS (SELECT 1 FROM subscription_payees s WHERE s.payee_id = p.id)
         AND NOT EXISTS (SELECT 1 FROM habit_payees h WHERE h.payee_id = p.id)
         AND NOT EXISTS (
           SELECT 1 FROM categorization_rules r
            WHERE r.workspace_id = p.workspace_id AND r.conditions::text LIKE '%' || p.id || '%')
    `);
    await queryRunner.query('DROP TABLE crypto_untouched_payees');
  }

  /** The old keys named look-alike addresses alike; they are not brought back. */
  public async down(): Promise<void> {}
}
