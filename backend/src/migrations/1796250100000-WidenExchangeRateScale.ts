import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Exchange rates keep twelve decimals (numeric(22,12); ten whole digits stay), so a rate such as
 * 0.000012345 (JPY or KWD against a large unit, a crypto pair) is stored as quoted instead of
 * being cut to eight decimals. Covers the provider table, a workspace's manual rates and the
 * rate a statement row carries (was numeric(10,4)). Every stored value is kept as it is; no
 * amount is recomputed.
 *
 * The same pass widens `transactions.crypto_fee_fiat` (numeric(15,2) to numeric(17,4), so a
 * three-decimal currency keeps its fils; thirteen whole digits stay), so the big table is
 * rewritten once, not once per column.
 *
 * Locking: ALTER ... TYPE with a larger scale rewrites the table under ACCESS EXCLUSIVE
 * (reads and writes wait). `exchange_rates` and `workspace_exchange_rates` are small (one row per
 * pair and day). `transactions` is the large one: one rewrite for both columns, which rebuilds
 * every index on the table. The work is not batched; announce the upgrade. On a generated table of
 * 2 million rows (1.1 GB with indexes) the upgrade took 47 seconds on a busy machine; time
 * on real data is not measured.
 *
 * Triggers are left alone: Postgres refuses a retype only when a trigger names the column (in
 * UPDATE OF or WHEN), and none of `transactions`' triggers names these two columns. A trigger
 * added later that does would make this migration fail loudly, not silently.
 *
 * Down rounds to the old scale (eight decimals; four on `transactions`; cents for the fee) and
 * fails with "numeric field overflow" if a rate needs more whole digits than the old column held
 * (a transaction rate of 1,000,000 or more); nothing is changed then. It also refuses, with a
 * message naming the table, when a rate that is not zero would round to zero at the old scale
 * (a transaction rate under 0.00005, a provider or manual rate under 0.000000005): such a rate
 * would turn into a free conversion, silently, so it must be dealt with first.
 */
export class WidenExchangeRateScale1796250100000 implements MigrationInterface {
  name = 'WidenExchangeRateScale1796250100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['exchange_rates', 'workspace_exchange_rates']) {
      await queryRunner.query(`ALTER TABLE "${table}" ALTER COLUMN "rate" TYPE numeric(22,12)`);
    }
    await queryRunner.query(
      `ALTER TABLE "transactions"
         ALTER COLUMN "exchange_rate" TYPE numeric(22,12),
         ALTER COLUMN "crypto_fee_fiat" TYPE numeric(17,4)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // [table, column, decimals the old column keeps]
    for (const [table, column, decimals] of [
      ['exchange_rates', 'rate', 8],
      ['workspace_exchange_rates', 'rate', 8],
      ['transactions', 'exchange_rate', 4],
    ] as const) {
      const [{ count }] = await queryRunner.query(
        `SELECT count(*)::int AS count FROM "${table}"
          WHERE "${column}" <> 0 AND round("${column}", ${decimals}) = 0`,
      );
      if (count > 0) {
        throw new Error(
          `Cannot narrow ${table}.${column} to ${decimals} decimals: ${count} rate(s) are not zero but would round to 0. ` +
            'Correct or delete them first, nothing was changed.',
        );
      }
    }
    for (const table of ['exchange_rates', 'workspace_exchange_rates']) {
      await queryRunner.query(`ALTER TABLE "${table}" ALTER COLUMN "rate" TYPE numeric(18,8)`);
    }
    await queryRunner.query(
      `ALTER TABLE "transactions"
         ALTER COLUMN "exchange_rate" TYPE numeric(10,4),
         ALTER COLUMN "crypto_fee_fiat" TYPE numeric(15,2)`,
    );
  }
}
