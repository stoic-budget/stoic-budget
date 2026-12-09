import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Exchange rates keep twelve decimals (numeric(22,12); ten whole digits stay), so a rate such as
 * 0.000012345 (JPY or KWD against a large unit, a crypto pair) is stored as quoted instead of
 * being cut to eight decimals. Covers the provider table, a workspace's manual rates and the
 * rate a statement row carries (was numeric(10,4)). Every stored value is kept as it is; no
 * amount is recomputed.
 *
 * Locking: ALTER ... TYPE with a larger scale rewrites the table under ACCESS EXCLUSIVE.
 * `exchange_rates` and `workspace_exchange_rates` are small (one row per pair and day).
 * `transactions` is the large one: its rewrite is the only slow step, and it rebuilds every
 * index on the table. Announce the upgrade; the work is not batched. The table's own triggers
 * (Postgres refuses to retype a column a trigger names) are dropped and put back exactly as
 * the database defines them, in the same transaction.
 *
 * Down rounds to the old scale (eight decimals; four on `transactions`) and fails with
 * "numeric field overflow" if a rate needs more whole digits than the old column held.
 */
interface Target {
  table: string;
  column: string;
  old: string;
}

const TARGETS: Target[] = [
  { table: 'exchange_rates', column: 'rate', old: '18,8' },
  { table: 'workspace_exchange_rates', column: 'rate', old: '18,8' },
  { table: 'transactions', column: 'exchange_rate', old: '10,4' },
];

async function retype(queryRunner: QueryRunner, direction: 'up' | 'down'): Promise<void> {
  for (const { table, column, old } of TARGETS) {
    const triggers: { name: string; definition: string }[] = await queryRunner.query(
      `SELECT tgname AS name, pg_get_triggerdef(oid) AS definition
         FROM pg_trigger WHERE tgrelid = $1::regclass AND NOT tgisinternal`,
      [`"${table}"`],
    );
    for (const { name } of triggers) {
      await queryRunner.query(`DROP TRIGGER "${name}" ON "${table}"`);
    }
    await queryRunner.query(
      `ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE numeric(${
        direction === 'up' ? '22,12' : old
      })`,
    );
    for (const { definition } of triggers) {
      await queryRunner.query(definition);
    }
  }
}

export class WidenExchangeRateScale1796250100000 implements MigrationInterface {
  name = 'WidenExchangeRateScale1796250100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await retype(queryRunner, 'up');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await retype(queryRunner, 'down');
  }
}
