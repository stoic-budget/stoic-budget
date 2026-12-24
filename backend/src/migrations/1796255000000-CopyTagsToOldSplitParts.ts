import type { MigrationInterface, QueryRunner } from 'typeorm';

const NAME = 'CopyTagsToOldSplitParts1796255000000';

/**
 * Gives the parts of an old split the tags of the row they were split from.
 *
 * Before #1857 a split left the tags on the original row (part 0) and none on
 * the new parts, so a tag counted only that part's money (#1852). Today a split
 * copies the tags to every part; this does the same for the groups split before.
 *
 * What it matches: a split group where part 0 has tags and every other part has
 * none. Part 0's tags, shared and private alike, are copied onto those other
 * parts that the same people can read as part 0: both shared, or both private
 * to the same member (`readersOf` in `repoint-split-parts.ts`). Otherwise a tag
 * on a row one member keeps private would show on a part the household sees, or
 * the reverse. Only tags of the same workspace are copied.
 *
 * Left alone: a group where another part has tags (two tagged parts, or tags on
 * a later part alone), which reads as tagged by hand; a group whose part 0 is
 * gone; parts read by other people than part 0; past versions of a workspace.
 *
 * The dates rule out two other ways to reach that shape. A tag created after a
 * part was made was never on the row when it was split, so it is not copied
 * onto that part. A split made by an app import (YNAB, Actual, Firefly) writes
 * every part in one database transaction, so its parts share part 0's
 * `created_at`; a real split's other parts are newer than part 0. Backups keep
 * `created_at` on rows and tags, so a restored group reads the same.
 *
 * What the dates cannot tell from an old split, and is spread all the same:
 * - a tag that already existed, put by hand on part 0 alone after the split;
 * - a split made after #1857 whose tags someone then took off every other part
 *   by hand: they come back.
 *
 * Each link written is logged in `transaction_data_fixes`; `down` takes exactly
 * those out again.
 */
export class CopyTagsToOldSplitParts1796255000000 implements MigrationInterface {
  name = NAME;

  public async up(queryRunner: QueryRunner): Promise<void> {
    // The groups to fill, in a table of their own: its
    // statistics keep the copy below a hash join. Joined as a CTE, Postgres
    // guessed one group and looped over every row once per group (8,000 groups
    // took a minute, 60,000 did not finish in 11).
    await queryRunner.query('DROP TABLE IF EXISTS old_split_tag_sources');
    await queryRunner.query(`
      CREATE TEMP TABLE old_split_tag_sources AS
      WITH parts AS (
        SELECT t.id, t.workspace_id, t.split_group_id, t.split_index,
               EXISTS (SELECT 1 FROM transaction_tags tt WHERE tt.transaction_id = t.id) AS tagged
          FROM transactions t
          JOIN workspaces ws ON ws.id = t.workspace_id AND ws.kind = 'standard'
         WHERE t.split_group_id IS NOT NULL
      ),
      old_groups AS (
        SELECT workspace_id, split_group_id, (array_agg(id) FILTER (WHERE tagged))[1] AS source_id
          FROM parts
         GROUP BY workspace_id, split_group_id
        HAVING COUNT(*) > 1 AND COUNT(*) FILTER (WHERE tagged) = 1
           AND COUNT(*) FILTER (WHERE tagged AND split_index = 0) = 1
      )
      SELECT workspace_id, split_group_id, source_id FROM old_groups
    `);
    await queryRunner.query('ANALYZE old_split_tag_sources');
    await queryRunner.query(
      `
      WITH added AS (
        INSERT INTO transaction_tags (transaction_id, tag_id)
        SELECT p.id, tt.tag_id
          FROM old_split_tag_sources g
          JOIN transactions src ON src.id = g.source_id AND src.workspace_id = g.workspace_id
          JOIN transactions p
            ON p.workspace_id = g.workspace_id AND p.split_group_id = g.split_group_id
           AND NOT EXISTS (SELECT 1 FROM transaction_tags x WHERE x.transaction_id = p.id)
           -- Only onto a part the same people read as part 0.
           AND p.is_private = src.is_private
           AND (NOT src.is_private OR p.owner_member_id IS NOT DISTINCT FROM src.owner_member_id)
          JOIN transaction_tags tt ON tt.transaction_id = g.source_id
          -- A tag made after the part, or a part as old as part 0 (an app
          -- import writes every part at once), was never left behind by a split.
          JOIN tags tg ON tg.id = tt.tag_id AND tg.workspace_id = g.workspace_id
           AND tg.created_at <= p.created_at AND p.created_at > src.created_at
        ON CONFLICT DO NOTHING
        RETURNING transaction_id, tag_id
      )
      INSERT INTO transaction_data_fixes (migration, workspace_id, transaction_id, previous)
      SELECT $1, t.workspace_id, a.transaction_id, jsonb_build_object('addedTagId', a.tag_id)
        FROM added a
        JOIN transactions t ON t.id = a.transaction_id
      `,
      [NAME],
    );
    await queryRunner.query('DROP TABLE old_split_tag_sources');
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
