import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tax rates (a workspace's own and the jurisdiction rates they are adopted from) go from
 * numeric(5,2) to numeric(9,4), so a rate of 7.55 % or 8.255 % is stored exactly instead of
 * being rounded to two decimals. Every stored value is kept as it is (only a zero scale pad is
 * added); no amount is recomputed.
 *
 * Both tables hold a handful of rows per workspace, so the table rewrite that a larger scale
 * needs takes milliseconds. ALTER ... TYPE is repeatable: a second run changes nothing.
 *
 * Down rounds a third or fourth decimal to two, as the old column did.
 */
const TABLES = ['tax_rates', 'tax_jurisdiction_rates'];

export class WidenTaxRateScale1796250000000 implements MigrationInterface {
  name = 'WidenTaxRateScale1796250000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of TABLES) {
      await queryRunner.query(`ALTER TABLE "${table}" ALTER COLUMN "rate" TYPE numeric(9,4)`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of TABLES) {
      await queryRunner.query(`ALTER TABLE "${table}" ALTER COLUMN "rate" TYPE numeric(5,2)`);
    }
  }
}
