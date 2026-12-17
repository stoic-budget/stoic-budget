import type { MigrationInterface, QueryRunner } from 'typeorm';
import { payeeKeyOf } from '../common/utils/payee-key.util';

/** Rows per INSERT when the old keys are written down. */
const CHUNK = 5000;

/**
 * Synced crypto transfers were keyed to payees by their shortened address
 * (`0xabcd…1234` keyed as "0xabcd 1234") or, when both halves looked like
 * reference numbers, by their purpose ("Sent 0.5 ETH" keyed as "sent eth"). So
 * a poisoned look-alike address shared the real one's payee, and every send of
 * a coin shared another. From now on the key is the network and the whole
 * address (`cryptoPayeeKey`), and an address has a payee only once named.
 *
 * The rows are keyed again, then:
 * - a row whose payee someone picked (`payee_source`) keeps it;
 * - a payee the user made their own (renamed, a mode or category, a logo, a
 *   website or tax details, a row categorised by hand, rows outside crypto)
 *   stays the name of each address it holds, unless it holds two different
 *   addresses with one old key (a look-alike, or unrelated addresses under
 *   one purpose): neither keeps it;
 * - every other crypto row loses its payee, and a payee left without rows that
 *   only crypto rows made and nobody touched goes;
 * - the old keys go from the aliases, unless a bank row still uses one.
 *
 * Keep the key expression in step with `crypto-payee-key.ts`. `down` is empty:
 * the old keys named look-alike addresses alike and are not brought back.
 */
export class KeyCryptoPayeesByAddress1796251000000 implements MigrationInterface {
  name = 'KeyCryptoPayeesByAddress1796251000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE transactions
         SET payee_key = 'crypto:' || lower(btrim(counterparty_bank)) || ':' ||
             CASE WHEN btrim(counterparty_account) ~* '^0x[0-9a-f]{40}$'
                    OR (lower(btrim(counterparty_bank)) = 'bitcoin'
                        AND btrim(counterparty_account) ~* '^(bc|tb)1')
                  THEN lower(btrim(counterparty_account))
                  ELSE btrim(counterparty_account) END
       WHERE crypto_wallet_id IS NOT NULL
         AND btrim(coalesce(counterparty_account, '')) <> ''
         AND btrim(coalesce(counterparty_bank, '')) <> ''
    `);
    // A split part has no wallet of its own: it takes its transfer's key.
    await queryRunner.query(`
      UPDATE transactions t SET payee_key = s.payee_key
        FROM transactions s
       WHERE s.workspace_id = t.workspace_id AND s.split_group_id = t.split_group_id
         AND s.crypto_wallet_id IS NOT NULL AND s.payee_key LIKE 'crypto:%'
         AND t.crypto_wallet_id IS NULL AND t.split_group_id IS NOT NULL
    `);

    await this.writeOldKeys(queryRunner);

    // Payees that crypto rows made and nobody touched: all their rows are
    // address-keyed and their name is still one of those rows' descriptors.
    await queryRunner.query(`
      CREATE TEMP TABLE crypto_untouched_payees AS
      SELECT p.id FROM payees p
       WHERE p.mode = 'auto' AND p.category_id IS NULL
         AND p.website IS NULL AND p.logo_file IS NULL
         AND p.country_code IS NULL AND p.vat_id IS NULL AND p.supply_type IS NULL
         AND EXISTS (SELECT 1 FROM transactions t WHERE t.payee_id = p.id)
         AND NOT EXISTS (
           SELECT 1 FROM transactions t
            WHERE t.payee_id = p.id
              AND (t.payee_key IS NULL OR t.payee_key NOT LIKE 'crypto:%' OR t.payee_source IS NOT NULL
                   OR t.category_source = 'manual'))
         AND EXISTS (
           SELECT 1 FROM transactions t
            WHERE t.payee_id = p.id
              AND p.name IN (btrim(t.counterparty_name), left(btrim(t.payment_purpose), 200)))
    `);

    // A payee the user made their own names each address it holds, unless it
    // holds a look-alike: another address the old key could not tell apart.
    await queryRunner.query(`
      INSERT INTO payee_aliases (workspace_id, payee_key, payee_id)
      SELECT DISTINCT t.workspace_id, t.payee_key, t.payee_id
        FROM transactions t
       WHERE t.payee_key LIKE 'crypto:%' AND t.payee_id IS NOT NULL AND t.payee_source IS NULL
         AND t.payee_id NOT IN (SELECT id FROM crypto_untouched_payees)
         AND NOT EXISTS (
           SELECT 1 FROM transactions o
             JOIN crypto_old_keys ko ON ko.id = o.id
             JOIN crypto_old_keys kt ON kt.id = t.id
            WHERE o.payee_id = t.payee_id AND o.payee_key LIKE 'crypto:%'
              AND ko.old_key = kt.old_key
              AND lower(o.counterparty_account) <> lower(t.counterparty_account))
         AND NOT EXISTS (
           SELECT 1 FROM transactions o
            WHERE o.workspace_id = t.workspace_id AND o.payee_key = t.payee_key
              AND o.payee_source IS NULL AND o.payee_id IS NOT NULL
              AND o.payee_id <> t.payee_id)
      ON CONFLICT DO NOTHING
    `);

    // Every crypto row follows its address: the kept name, or none.
    await queryRunner.query(`
      UPDATE transactions t SET payee_id = a.payee_id
        FROM payee_aliases a
       WHERE a.workspace_id = t.workspace_id AND a.payee_key = t.payee_key
         AND t.payee_key LIKE 'crypto:%' AND t.payee_source IS NULL
         AND t.payee_id IS DISTINCT FROM a.payee_id
    `);
    await queryRunner.query(`
      UPDATE transactions t SET payee_id = NULL
       WHERE t.payee_key LIKE 'crypto:%' AND t.payee_source IS NULL AND t.payee_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM payee_aliases a
            WHERE a.workspace_id = t.workspace_id AND a.payee_key = t.payee_key)
    `);

    // Aliases go with the payee (ON DELETE CASCADE). One a subscription, a
    // habit or a rule (a condition or what it sets) names is kept.
    await queryRunner.query(`
      DELETE FROM payees p
       WHERE p.id IN (SELECT id FROM crypto_untouched_payees)
         AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.payee_id = p.id)
         AND NOT EXISTS (SELECT 1 FROM subscription_payees s WHERE s.payee_id = p.id)
         AND NOT EXISTS (SELECT 1 FROM habit_payees h WHERE h.payee_id = p.id)
         AND NOT EXISTS (
           SELECT 1 FROM categorization_rules r
            WHERE r.workspace_id = p.workspace_id
              AND (r.conditions::text LIKE '%' || p.id || '%' OR r.result::text LIKE '%' || p.id || '%'))
    `);
    // The old keys left as aliases would still lead a look-alike to the payee
    // (the tax lookup of an unnamed row). One a bank row still uses stays.
    await queryRunner.query(`
      DELETE FROM payee_aliases a
       USING (SELECT DISTINCT t.workspace_id, k.old_key FROM crypto_old_keys k
                JOIN transactions t ON t.id = k.id) old
       WHERE a.workspace_id = old.workspace_id AND a.payee_key = old.old_key
         AND NOT EXISTS (
           SELECT 1 FROM transactions b
            WHERE b.workspace_id = a.workspace_id AND b.payee_key = a.payee_key)
    `);
    await queryRunner.query('DROP TABLE crypto_untouched_payees');
    await queryRunner.query('DROP TABLE crypto_old_keys');
  }

  public async down(): Promise<void> {}

  /** The key each crypto row had under the old rule, worked out by the old rule's code. */
  private async writeOldKeys(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE TEMP TABLE crypto_old_keys (id uuid PRIMARY KEY, old_key text NOT NULL)',
    );
    const rows: Array<{ id: string; name: string | null; purpose: string | null }> =
      await queryRunner.query(
        `SELECT id, counterparty_name AS name, payment_purpose AS purpose
           FROM transactions WHERE payee_key LIKE 'crypto:%'`,
      );
    const keyed = rows.flatMap(row => {
      const key = payeeKeyOf({ counterpartyName: row.name, paymentPurpose: row.purpose });
      return key ? [{ id: row.id, key }] : [];
    });
    for (let start = 0; start < keyed.length; start += CHUNK) {
      const chunk = keyed.slice(start, start + CHUNK);
      await queryRunner.query(
        'INSERT INTO crypto_old_keys (id, old_key) SELECT * FROM unnest($1::uuid[], $2::text[])',
        [chunk.map(row => row.id), chunk.map(row => row.key)],
      );
    }
  }
}
