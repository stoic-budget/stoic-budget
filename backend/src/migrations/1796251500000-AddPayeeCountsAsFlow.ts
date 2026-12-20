import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets a person count every transfer to a named crypto address as income or
 * spending ("everything I send to this shop is a purchase"). The flag lives on
 * the address's payee; the rows it reaches get `transactions.counts_as_flow`
 * (see payees/payee-flow-rule), so the flows predicate is unchanged. Every
 * existing payee stays false, so no figure changes until someone turns it on.
 * `down` drops the payee flag only: the rows keep the tick it gave them.
 */
export class AddPayeeCountsAsFlow1796251500000 implements MigrationInterface {
  name = 'AddPayeeCountsAsFlow1796251500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "payees" ADD COLUMN IF NOT EXISTS "counts_as_flow" boolean NOT NULL DEFAULT false',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "payees" DROP COLUMN IF EXISTS "counts_as_flow"');
  }
}
