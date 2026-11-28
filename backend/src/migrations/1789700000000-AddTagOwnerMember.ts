import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A tag only its author sees: `owner_member_id` names the membership, NULL is
 * a tag the whole workspace shares (every existing tag).
 *
 * ON DELETE CASCADE, unlike a transaction's owner: a member who leaves takes
 * their private tags with them. Turning them into shared tags would show the
 * household what that person chose to keep to themselves. The links go with
 * the tag through the join tables' own cascades; the rows stay.
 */
export class AddTagOwnerMember1789700000000 implements MigrationInterface {
  name = 'AddTagOwnerMember1789700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE tags
      ADD COLUMN IF NOT EXISTS owner_member_id uuid NULL
    `);
    // Safe to run again: Postgres has no ADD CONSTRAINT IF NOT EXISTS.
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE tags
        ADD CONSTRAINT "FK_tags_owner_member"
        FOREIGN KEY (owner_member_id) REFERENCES workspace_members(id) ON DELETE CASCADE;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_tags_owner_member"
      ON tags (workspace_id, owner_member_id)
      WHERE owner_member_id IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Down would make every private tag shared: drop them instead, as a leaving member would.
    await queryRunner.query('DELETE FROM tags WHERE owner_member_id IS NOT NULL');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_tags_owner_member"');
    await queryRunner.query('ALTER TABLE tags DROP CONSTRAINT IF EXISTS "FK_tags_owner_member"');
    await queryRunner.query('ALTER TABLE tags DROP COLUMN IF EXISTS owner_member_id');
  }
}
