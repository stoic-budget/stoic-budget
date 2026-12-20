import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The opt-in monthly recap: a preference of its own, off for everyone, and the
 * latest month sent per workspace so a month is never sent twice.
 */
export class AddMonthlyRecap1796251600000 implements MigrationInterface {
  name = 'AddMonthlyRecap1796251600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "notification_preferences"
        ADD COLUMN "monthly_recap" boolean NOT NULL DEFAULT false,
        ADD COLUMN "recap_sent" jsonb NOT NULL DEFAULT '{}'::jsonb
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "notification_preferences"
        DROP COLUMN "recap_sent",
        DROP COLUMN "monthly_recap"
    `);
  }
}
