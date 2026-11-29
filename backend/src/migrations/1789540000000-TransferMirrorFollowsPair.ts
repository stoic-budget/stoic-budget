import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A mirror row (`transfer_pair_source = 'mirror'`) is the other leg "transfer
 * to account" booked because that account had none. It exists only for its
 * pair, so the database keeps it with the row it mirrors, whatever path
 * changes that row (import undo, a plain DELETE, a cascade):
 *
 * - deleting a leg deletes its mirror partner instead of releasing it, which
 *   left the mirror as income or spending nobody had. A mirror on a filed tax
 *   return refuses the delete, as interest on one does, unless the workspace
 *   itself is going. The mirror's own delete then finds its partner gone, so
 *   this does not recurse.
 * - confirming (or un-confirming) a leg does the same to its mirror, so the
 *   two accounts move together and Review settles both at once.
 */
export class TransferMirrorFollowsPair1789540000000 implements MigrationInterface {
  name = 'TransferMirrorFollowsPair1789540000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "release_transfer_partner"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM "transactions"
           WHERE "workspace_id" = OLD."workspace_id"
             AND "transfer_pair_id" = OLD."transfer_pair_id"
             AND "id" <> OLD."id"
             AND "transfer_pair_source" = 'mirror' AND "tax_locked"
        ) AND EXISTS (SELECT 1 FROM "workspaces" WHERE "id" = OLD."workspace_id") THEN
          RAISE EXCEPTION 'delete on table "transactions" refused: the mirror of % is on a filed tax return', OLD."id"
            USING ERRCODE = 'foreign_key_violation';
        END IF;
        DELETE FROM "transactions"
         WHERE "workspace_id" = OLD."workspace_id"
           AND "transfer_pair_id" = OLD."transfer_pair_id"
           AND "id" <> OLD."id"
           AND "transfer_pair_source" = 'mirror';
        UPDATE "transactions"
           SET "transfer_pair_id" = NULL, "transfer_pair_source" = NULL, "transfer_pair_kind" = NULL
         WHERE "workspace_id" = OLD."workspace_id"
           AND "transfer_pair_id" = OLD."transfer_pair_id"
           AND "id" <> OLD."id";
        RETURN NULL;
      END;
      $$
    `);
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "transfer_mirror_follow_verified"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE "transactions"
           SET "is_verified" = NEW."is_verified"
         WHERE "workspace_id" = NEW."workspace_id"
           AND "transfer_pair_id" = NEW."transfer_pair_id"
           AND "id" <> NEW."id"
           AND "transfer_pair_source" = 'mirror'
           AND "is_verified" IS DISTINCT FROM NEW."is_verified";
        RETURN NULL;
      END;
      $$
    `);
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS "TRG_transactions_mirror_follow_verified" ON "transactions"
    `);
    // A mirror's own change does not fire it: only the row it mirrors leads.
    await queryRunner.query(`
      CREATE TRIGGER "TRG_transactions_mirror_follow_verified"
        AFTER UPDATE OF "is_verified" ON "transactions"
        FOR EACH ROW WHEN (
          NEW."is_verified" IS DISTINCT FROM OLD."is_verified"
          AND NEW."transfer_pair_id" IS NOT NULL
          AND NEW."transfer_pair_source" IS DISTINCT FROM 'mirror'
        )
        EXECUTE FUNCTION "transfer_mirror_follow_verified"()
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TRIGGER IF EXISTS "TRG_transactions_mirror_follow_verified" ON "transactions"',
    );
    await queryRunner.query('DROP FUNCTION IF EXISTS "transfer_mirror_follow_verified"()');
    // The function of 1788155000000-ReleaseTransferPartnerOnDelete.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "release_transfer_partner"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE "transactions"
           SET "transfer_pair_id" = NULL, "transfer_pair_source" = NULL, "transfer_pair_kind" = NULL
         WHERE "workspace_id" = OLD."workspace_id"
           AND "transfer_pair_id" = OLD."transfer_pair_id"
           AND "id" <> OLD."id";
        RETURN NULL;
      END;
      $$
    `);
  }
}
