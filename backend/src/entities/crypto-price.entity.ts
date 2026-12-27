import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * A coin's USD price on one UTC day, keyed by the price source's own coin id.
 *
 * Kept apart from `exchange_rates` on purpose: a ticker is no key for a coin.
 * GEL, RON and MNT are currencies and listed coins at once, so a price filed
 * under the ticker would answer for the currency's rate, and the other way round.
 */
@Entity('crypto_prices')
export class CryptoPrice {
  @PrimaryColumn({ name: 'coingecko_id', type: 'varchar', length: 100 })
  coingeckoId: string;

  /** `YYYY-MM-DD`; a `date` column comes back as that text. */
  @PrimaryColumn({ name: 'price_date', type: 'date' })
  priceDate: string;

  /** Text, as `numeric` arrives: a memecoin's price has more places than a float keeps. */
  @Column({ name: 'usd', type: 'decimal', precision: 38, scale: 18 })
  usd: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
