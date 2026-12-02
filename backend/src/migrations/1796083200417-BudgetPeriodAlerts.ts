import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The closed budget periods a "was exceeded" notice already named (#663): the
 * primary key makes naming a period a claim only one check wins, whichever
 * backend runs it.
 */
export class BudgetPeriodAlerts1796083200417 implements MigrationInterface {
  name = 'BudgetPeriodAlerts1796083200417';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "budget_period_alerts" (
        "budget_id" uuid NOT NULL,
        "period_start" date NOT NULL,
        "workspace_id" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_budget_period_alerts" PRIMARY KEY ("budget_id", "period_start"),
        CONSTRAINT "FK_budget_period_alerts_budget" FOREIGN KEY ("budget_id")
          REFERENCES "budgets"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_budget_period_alerts_workspace" FOREIGN KEY ("workspace_id")
          REFERENCES "workspaces"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_budget_period_alerts_workspace" ON "budget_period_alerts" ("workspace_id")',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "budget_period_alerts"');
  }
}
