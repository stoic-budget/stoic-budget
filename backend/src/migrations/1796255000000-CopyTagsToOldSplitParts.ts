import type { MigrationInterface, QueryRunner } from 'typeorm';

const NAME = 'CopyTagsToOldSplitParts1796255000000';

/**
 * Gives the parts of an old split the tags of the row they were split from.
 *
 * Before #1857 a split left the tags on the original row (part 0) and none on
 * the new parts, so a tag counted only that part's money (#1852). Today a split
 * copies the tags to every part; this does the same for the groups split before.
 *
 * Only the shape the old split left: in a split group, part 0 (the row that was
 * split) has tags and every other part has none. Part 0's tags, shared and
 * private alike, are copied onto the others. Left alone: a group where another
 * part has tags (two tagged parts, or tags on a later part alone), which reads
 * as tagged by hand since; a group whose part 0 is gone; past versions of a
 * workspace. A tag someone put by hand on part 0 alone after an old split, with
 * no tag on any other part, looks the same and is spread to the whole charge too.
 *
 * Each link written is logged in `transaction_data_fixes`; `down` takes exactly
 * those out again.
 */
export class CopyTagsToOldSplitParts1796255000000 implements MigrationInterface {
  name = NAME;

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `
      WITH parts AS (
        SELECT t.id, t.workspace_id, t.split_group_id, t.split_index,
               EXISTS (SELECT 1 FROM transaction_tags tt WHERE tt.transaction_id = t.id) AS tagged
          FROM transactions t
          JOIN workspaces ws ON ws.id = t.workspace_id AND ws.kind = 'standard'
         WHERE t.split_group_id IS NOT NULL
      ),
      old_groups AS (
        SELECT workspace_id, split_group_id, (array_agg(id) FILTER (WHERE tagged))[1] AS tagged_id
          FROM parts
         GROUP BY workspace_id, split_group_id
        HAVING COUNT(*) > 1 AND COUNT(*) FILTER (WHERE tagged) = 1
           AND COUNT(*) FILTER (WHERE tagged AND split_index = 0) = 1
      ),
      added AS (
        INSERT INTO transaction_tags (transaction_id, tag_id)
        SELECT p.id, tt.tag_id
          FROM old_groups g
          JOIN parts p
            ON p.workspace_id = g.workspace_id AND p.split_group_id = g.split_group_id
           AND NOT p.tagged
          JOIN transaction_tags tt ON tt.transaction_id = g.tagged_id
          JOIN tags tg ON tg.id = tt.tag_id AND tg.workspace_id = g.workspace_id
        ON CONFLICT DO NOTHING
        RETURNING transaction_id, tag_id
      )
      INSERT INTO transaction_data_fixes (migration, workspace_id, transaction_id, previous)
      SELECT $1, p.workspace_id, a.transaction_id, jsonb_build_object('addedTagId', a.tag_id)
        FROM added a
        JOIN parts p ON p.id = a.transaction_id
      `,
      [NAME],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `
      DELETE FROM transaction_tags tt
       USING transaction_data_fixes x
        JOIN transactions t ON t.id = x.transaction_id AND t.workspace_id = x.workspace_id
       WHERE x.migration = $1
         AND tt.transaction_id = x.transaction_id
         AND tt.tag_id = (x.previous ->> 'addedTagId')::uuid
      `,
      [NAME],
    );
    await queryRunner.query('DELETE FROM transaction_data_fixes WHERE migration = $1', [NAME]);
  }
}
