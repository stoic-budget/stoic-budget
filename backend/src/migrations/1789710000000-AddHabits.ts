import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Habits: a tag of kind `habit` (always private, with an icon), and the
 * payees each habit remembers, whose rows get the habit on their own.
 */
export class AddHabits1789710000000 implements MigrationInterface {
  name = 'AddHabits1789710000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE tags
      ADD COLUMN IF NOT EXISTS kind varchar(16) NOT NULL DEFAULT 'tag',
      ADD COLUMN IF NOT EXISTS icon varchar(120) NULL
    `);
    // Safe to run again: Postgres has no ADD CONSTRAINT IF NOT EXISTS.
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE tags ADD CONSTRAINT "CHK_tags_kind" CHECK (kind IN ('tag', 'habit'));
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE tags
        ADD CONSTRAINT "CHK_tags_habit_private" CHECK (kind <> 'habit' OR owner_member_id IS NOT NULL);
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS habit_payees (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        tag_id uuid NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        payee_id uuid NOT NULL REFERENCES payees(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_habit_payees_tag_payee" UNIQUE (tag_id, payee_id)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_habit_payees_workspace_payee"
      ON habit_payees (workspace_id, payee_id)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS habit_payees');
    await queryRunner.query('ALTER TABLE tags DROP CONSTRAINT IF EXISTS "CHK_tags_habit_private"');
    await queryRunner.query('ALTER TABLE tags DROP CONSTRAINT IF EXISTS "CHK_tags_kind"');
    await queryRunner.query('ALTER TABLE tags DROP COLUMN IF EXISTS icon');
    await queryRunner.query('ALTER TABLE tags DROP COLUMN IF EXISTS kind');
  }
}
