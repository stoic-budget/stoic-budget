import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Money covered from one budget to another for a single period, kept on both
 * budgets next to their limit history so every reader of a period's limit sees it.
 */
export class AddBudgetPeriodMoves1796252000000 implements MigrationInterface {
  name = 'AddBudgetPeriodMoves1796252000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "budgets" ADD COLUMN "period_moves" jsonb NOT NULL DEFAULT '[]'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "budgets" DROP COLUMN "period_moves"`);
  }
}
