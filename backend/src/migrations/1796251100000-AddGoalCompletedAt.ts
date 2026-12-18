import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * When someone marked a goal done. Null while it is open. A goal is never
 * closed by itself: a goal that follows an account loses its progress after
 * the purchase, so only the person can say it is over.
 */
export class AddGoalCompletedAt1796251100000 implements MigrationInterface {
  name = 'AddGoalCompletedAt1796251100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "goals" ADD COLUMN "completed_at" timestamptz`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "goals" DROP COLUMN "completed_at"`);
  }
}
