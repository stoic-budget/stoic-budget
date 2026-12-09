import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The last money columns a user's own amount lands in that still held two decimals go to
 * numeric(17,4), like the ones #1216 widened: `balance_snapshots.amount` (a balance-sheet value
 * typed by hand or imported), `data_entries.amount` and `transactions.crypto_fee_fiat`. A
 * three-decimal currency (KWD, BHD, OMR) is now kept to the fils there too. Thirteen whole
 * digits stay, so up changes no stored value and rounds none; no amount is recomputed.
 *
 * Left at two decimals on purpose: invoices, credit notes and their lines and applications. They
 * are priced in minor units of two (cents; whole yen from pricing version 3) and issued in
 * statutory formats that work in cents, so no three-decimal value is ever produced for them and
 * widening the columns would change nothing a user sees.
 *
 * Locking: each retype rewrites its table under ACCESS EXCLUSIVE. `balance_snapshots` and
 * `data_entries` are small (a row per account and day, a row per manual entry). `transactions`
 * is the large one (its rewrite rebuilds every index on it). Announce the upgrade; the work is
 * not batched. The table's own triggers (Postgres refuses to retype a column a trigger names)
 * are dropped and put back exactly as the database defines them, in the same transaction.
 *
 * Down rounds a third or fourth decimal back to cents.
 */
const TARGETS = [
  { table: 'balance_snapshots', column: 'amount' },
  { table: 'data_entries', column: 'amount' },
  { table: 'transactions', column: 'crypto_fee_fiat' },
];

async function retype(queryRunner: QueryRunner, type: string): Promise<void> {
  for (const { table, column } of TARGETS) {
    const triggers: { name: string; definition: string }[] = await queryRunner.query(
      `SELECT tgname AS name, pg_get_triggerdef(oid) AS definition
         FROM pg_trigger WHERE tgrelid = $1::regclass AND NOT tgisinternal`,
      [`"${table}"`],
    );
    for (const { name } of triggers) {
      await queryRunner.query(`DROP TRIGGER "${name}" ON "${table}"`);
    }
    await queryRunner.query(
      `ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE numeric(${type})`,
    );
    for (const { definition } of triggers) {
      await queryRunner.query(definition);
    }
  }
}

export class WidenSnapshotAndEntryScale1796250200000 implements MigrationInterface {
  name = 'WidenSnapshotAndEntryScale1796250200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await retype(queryRunner, '17,4');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await retype(queryRunner, '15,2');
  }
}
