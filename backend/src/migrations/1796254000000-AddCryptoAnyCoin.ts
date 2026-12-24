import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The 22 coins priced before this migration, with the CoinGecko id their prices
 * were fetched by. Written out here rather than imported: a migration must copy
 * what was true when it was written, whatever the list becomes later.
 */
const PRICED_BEFORE: ReadonlyArray<readonly [ticker: string, coingeckoId: string]> = [
  ['ETH', 'ethereum'],
  ['WETH', 'weth'],
  ['USDT', 'tether'],
  ['USDC', 'usd-coin'],
  ['DAI', 'dai'],
  ['WBTC', 'wrapped-bitcoin'],
  ['LINK', 'chainlink'],
  ['UNI', 'uniswap'],
  ['AAVE', 'aave'],
  ['MATIC', 'matic-network'],
  ['ARB', 'arbitrum'],
  ['OP', 'optimism'],
  ['TRX', 'tron'],
  ['POL', 'polygon-ecosystem-token'],
  ['BTC', 'bitcoin'],
  ['SOL', 'solana'],
  ['LDO', 'lido-dao'],
  ['SHIB', 'shiba-inu'],
  ['PEPE', 'pepe'],
  ['CRV', 'curve-dao-token'],
  ['MKR', 'maker'],
  ['ENS', 'ethereum-name-service'],
];

/**
 * Prices any coin, not only the 22 above.
 *
 * - `crypto_prices`: coin prices by CoinGecko id. They lived in `exchange_rates`
 *   under the ticker, where a coin called GEL would read the lari's rate. The
 *   CoinGecko rows are copied, never moved: `exchange_rates` keeps them.
 * - `workspace_coins`: which coin a ticker outside the list means in a workspace.
 * - `crypto_wallets.awaiting_coin`: imported rows that wait for their coin or price.
 */
export class AddCryptoAnyCoin1796254000000 implements MigrationInterface {
  name = 'AddCryptoAnyCoin1796254000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "crypto_prices" (
        "coingecko_id" varchar(100) NOT NULL,
        "price_date" date NOT NULL,
        "usd" numeric(38,18) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_crypto_prices" PRIMARY KEY ("coingecko_id", "price_date")
      )
    `);
    const values = PRICED_BEFORE.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2})`);
    await queryRunner.query(
      `INSERT INTO "crypto_prices" ("coingecko_id", "price_date", "usd")
       SELECT coin.id, rate.rate_date, rate.rate
         FROM "exchange_rates" rate
         JOIN (VALUES ${values.join(', ')}) AS coin(ticker, id) ON coin.ticker = rate.base_currency
        WHERE rate.source = 'coingecko' AND rate.target_currency = 'USD'
       ON CONFLICT DO NOTHING`,
      PRICED_BEFORE.flat(),
    );

    await queryRunner.query(`
      CREATE TABLE "workspace_coins" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "workspace_id" uuid NOT NULL,
        "ticker" varchar(20) NOT NULL,
        "coingecko_id" varchar(100) NOT NULL,
        "name" varchar(200) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_workspace_coins" PRIMARY KEY ("id"),
        CONSTRAINT "FK_workspace_coins_workspace" FOREIGN KEY ("workspace_id")
          REFERENCES "workspaces"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_workspace_coins_workspace_ticker" ON "workspace_coins" ("workspace_id", "ticker")`,
    );

    await queryRunner.query(
      `ALTER TABLE "crypto_wallets" ADD COLUMN IF NOT EXISTS "awaiting_coin" jsonb`,
    );
  }

  /**
   * Rows that waited for a coin go with the column (the balances they were counted in
   * stay); importing the file again brings them back. Nothing is copied back into
   * `exchange_rates`: it still has every price it had before `up`.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "crypto_wallets" DROP COLUMN IF EXISTS "awaiting_coin"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "workspace_coins"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "crypto_prices"`);
  }
}
