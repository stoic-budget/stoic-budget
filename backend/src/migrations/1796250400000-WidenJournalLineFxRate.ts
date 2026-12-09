import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `journal_lines.fx_rate` goes from numeric(18,8) to numeric(22,12), the scale every exchange
 * rate now has (`WidenExchangeRateScale`), so a ledger line records its rate to twelve decimals
 * instead of eight (the base amount is converted at the unrounded rate). A rate such as
 * 0.000012345678 was stored as 0.00001235 (and one under 5e-9 as 0, which the positive check
 * refuses). Ten whole digits stay, so up changes no stored value; no booked amount is touched
 * (posted lines stay as they are: only new postings carry the longer rate).
 *
 * Locking: the retype rewrites `journal_lines` under ACCESS EXCLUSIVE (reads and writes wait)
 * and rebuilds its indexes; the rewrite does not fire the table's immutability trigger. The
 * work is not batched. The table is the ledger's biggest; announce the upgrade. On a generated
 * table of 2 million lines (520 MB with indexes) the upgrade took 26 seconds on a busy machine;
 * time on real data is not measured.
 *
 * Down rounds to eight decimals and fails with "numeric field overflow" or a violated
 * `CHK_journal_lines_fx_rate_positive` if a stored rate needs more whole digits, or is below
 * 5e-9 (it would round to 0); nothing is changed then.
 */
export class WidenJournalLineFxRate1796250400000 implements MigrationInterface {
  name = 'WidenJournalLineFxRate1796250400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "journal_lines" ALTER COLUMN "fx_rate" TYPE numeric(22,12)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "journal_lines" ALTER COLUMN "fx_rate" TYPE numeric(18,8)`,
    );
  }
}
