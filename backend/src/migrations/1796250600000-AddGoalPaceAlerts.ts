import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * "This goal will not make its date" notifications: what each goal was last
 * said to be, and a preference of their own. Budget alerts follow
 * `workspaceUpdated`, so its channels are copied: whoever gets those on their
 * phone gets these there too, and whoever switched them off gets neither.
 */
export class AddGoalPaceAlerts1796250600000 implements MigrationInterface {
  name = 'AddGoalPaceAlerts1796250600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "goal_pace_alerts" (
        "goal_id" uuid NOT NULL,
        "workspace_id" uuid NOT NULL,
        "problem" varchar(16),
        "forecast_month" varchar(7),
        "sent_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_goal_pace_alerts" PRIMARY KEY ("goal_id"),
        CONSTRAINT "FK_goal_pace_alerts_goal" FOREIGN KEY ("goal_id")
          REFERENCES "goals"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_goal_pace_alerts_workspace" FOREIGN KEY ("workspace_id")
          REFERENCES "workspaces"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_goal_pace_alerts_workspace" ON "goal_pace_alerts" ("workspace_id")',
    );
    await queryRunner.query(`
      ALTER TABLE "notification_preferences"
        ADD COLUMN "goal_pace" boolean NOT NULL DEFAULT true
    `);
    await queryRunner.query(
      'UPDATE "notification_preferences" SET "goal_pace" = "workspace_updated"',
    );
    await queryRunner.query(`
      UPDATE "notification_preferences"
      SET "channels" = "channels" || jsonb_build_object('goalPace', "channels"->'workspaceUpdated')
      WHERE "channels" ? 'workspaceUpdated'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "notification_preferences" SET "channels" = "channels" - 'goalPace'`,
    );
    await queryRunner.query('ALTER TABLE "notification_preferences" DROP COLUMN "goal_pace"');
    await queryRunner.query('DROP TABLE "goal_pace_alerts"');
  }
}
