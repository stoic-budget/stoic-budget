import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `transactions.crypto_reward`: interest or a staking reward an exchange paid.
 *
 * The backfill reads the operation the file named (`payment_purpose`) with the same names as
 * `crypto-rewards.ts`, on income from a file that is neither a move nor paired. A row that
 * cannot be told apart safely stays unflagged: a bare Kraken `earn` may be coins moving into
 * Earn. Importing the file again reads its subtype and flags the rewards.
 */
export class AddCryptoReward1796256400000 implements MigrationInterface {
  name = 'AddCryptoReward1796256400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "transactions" ADD "crypto_reward" boolean NOT NULL DEFAULT false',
    );
    // What the import appends when it has no price for the day.
    const operation = `regexp_replace("payment_purpose", ' · no price for this date$', '')`;
    await queryRunner.query(`
      UPDATE "transactions" SET "crypto_reward" = true
       WHERE "crypto_tx_hash" LIKE 'csv:%' AND "crypto_leg" = 'value'
         AND "transaction_type" = 'income' AND "transfer_pair_id" IS NULL
         AND (
           ("crypto_tx_hash" LIKE 'csv:binance:%'
             -- The first list is the import's for earnings: a staking redemption is a trade.
             AND ${operation} ~* 'interest|reward|earn|distribution|airdrop|dividend'
             AND ${operation} ~* 'interest|reward|earn|staking|launchpool|dividend'
             AND ${operation} !~* '^simple earn .*(subscription|redemption)|token swap'
             AND (${operation} !~* 'airdrop' OR ${operation} ~* 'launchpool'))
           OR ("crypto_tx_hash" LIKE 'csv:coinbase:%'
             AND split_part(${operation}, ' — ', 1) ~* 'reward|income|interest|inflation')
           OR ("crypto_tx_hash" LIKE 'csv:kraken:%' AND ${operation} ~* '^staking$')
         )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "transactions" DROP COLUMN "crypto_reward"');
  }
}
