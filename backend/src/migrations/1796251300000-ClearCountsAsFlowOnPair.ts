import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A crypto row the person counts as income or spending stops counting once it
 * becomes a transfer leg, and must not start again on an unlink: a row the
 * person ticked, linked as a move and later unlinked would silently come back
 * into spending. So joining a pair clears the tick.
 *
 * Pairs are written in many places (linking by hand, matching after a sync,
 * crypto moves between own wallets, "moved to another of my accounts",
 * investment contributions, imports), so the database clears it itself, as it
 * releases a partner on delete. The API refuses the tick on a row already
 * paired, but until now nothing stopped a ticked row from being paired: those
 * rows lose the tick here too. `down` keeps them unticked, which they would
 * have been had the rule been there from the start.
 */
export class ClearCountsAsFlowOnPair1796251300000 implements MigrationInterface {
  name = 'ClearCountsAsFlowOnPair1796251300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'UPDATE "transactions" SET "counts_as_flow" = false WHERE "transfer_pair_id" IS NOT NULL AND "counts_as_flow"',
    );
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "clear_counts_as_flow_on_pair"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        NEW."counts_as_flow" := false;
        RETURN NEW;
      END;
      $$
    `);
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS "TRG_transactions_clear_counts_as_flow_on_pair" ON "transactions"
    `);
    await queryRunner.query(`
      CREATE TRIGGER "TRG_transactions_clear_counts_as_flow_on_pair"
        BEFORE INSERT OR UPDATE OF "transfer_pair_id", "counts_as_flow" ON "transactions"
        FOR EACH ROW WHEN (NEW."transfer_pair_id" IS NOT NULL AND NEW."counts_as_flow")
        EXECUTE FUNCTION "clear_counts_as_flow_on_pair"()
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TRIGGER IF EXISTS "TRG_transactions_clear_counts_as_flow_on_pair" ON "transactions"',
    );
    await queryRunner.query('DROP FUNCTION IF EXISTS "clear_counts_as_flow_on_pair"()');
  }
}
