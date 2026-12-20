import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets a person count a crypto row as income or spending.
 *
 * A synced crypto transfer is a confirmed row in balances and net worth, but no
 * income or spending figure reads it unless it settles a bill: a swap or a move
 * between one's own wallets is neither. A real payment in crypto (a dinner paid
 * in USDT) is, and only the person can tell. The flag is read by the flows
 * predicate only (`onlyFlows` / `flowsSql`), and only on an unpaired crypto row.
 * Every existing row stays false, so no figure changes until someone ticks it.
 */
export class AddTransactionCountsAsFlow1796251200000 implements MigrationInterface {
  name = 'AddTransactionCountsAsFlow1796251200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "counts_as_flow" boolean NOT NULL DEFAULT false',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "transactions" DROP COLUMN IF EXISTS "counts_as_flow"');
  }
}
