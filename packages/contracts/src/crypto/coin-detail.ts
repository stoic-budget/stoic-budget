import * as Schema from 'effect/Schema';
import { DateOnly, MissingRate, type Wire } from '../common/wire';
import { CryptoHolding, CryptoWalletKind } from './crypto';

/** One wallet, exchange account or manual holding that holds the coin, and how much. */
export const CryptoCoinPlace = Schema.Struct({
  walletId: Schema.String,
  kind: CryptoWalletKind,
  label: Schema.NullOr(Schema.String),
  address: Schema.NullOr(Schema.String),
  chainName: Schema.String,
  /** Decimal string, as every coin amount. */
  amount: Schema.String,
});
export type CryptoCoinPlace = Wire<typeof CryptoCoinPlace>;

/**
 * `GET /crypto/holdings/:asset`: one coin's card. The figures are the holdings table's own
 * row (`holding`), so the card and the row never disagree.
 */
export const CryptoCoinDetail = Schema.Struct({
  /** Ticker, uppercase. */
  asset: Schema.String,
  /** The CoinGecko id it is priced as; null while no coin is known for the ticker. */
  coinId: Schema.NullOr(Schema.String),
  /** CoinGecko's name for that coin; null when it is not known. Never guessed. */
  name: Schema.NullOr(Schema.String),
  currency: Schema.String,
  /** What the places hold together, as a decimal string. */
  amount: Schema.String,
  /** The holdings table's row; null while the coin has no price. */
  holding: Schema.NullOr(CryptoHolding),
  /** No coin is known for the ticker: the person picks one. Without it, only the price is missing. */
  needsCoin: Schema.Boolean,
  places: Schema.Array(CryptoCoinPlace),
  /**
   * The price over the last year in `currency`, one point a day. A day without a price or a
   * rate is null, drawn as a gap. `unavailable`: CoinGecko did not give the history this time;
   * `none`: no coin is known to ask about.
   */
  history: Schema.Struct({
    status: Schema.Literals(['ready', 'unavailable', 'none']),
    points: Schema.Array(Schema.Struct({ date: DateOnly, price: Schema.NullOr(Schema.Number) })),
  }),
  /**
   * Coins bought or received (`in`) and sold or spent (`out`) in the chart's year. Moves between
   * the workspace's own places and gas are neither.
   */
  trades: Schema.Array(
    Schema.Struct({
      date: DateOnly,
      direction: Schema.Literals(['in', 'out']),
      amount: Schema.Number,
    }),
  ),
  /** Some purchases or sales are older than the chart's year: they are only in the list. */
  olderTrades: Schema.Boolean,
  /**
   * Interest and staking rewards of the last 365 days, the chart's year: the coins, and their
   * worth in `currency` at the price of the day each was received. `value` is null while any of
   * them has no price or rate, as the rest alone would read as the whole. Absent when none.
   */
  earned: Schema.optionalKey(
    Schema.Struct({ amount: Schema.String, value: Schema.NullOr(Schema.Number) }),
  ),
  /**
   * Imported rows of this coin not stored yet: waiting for the person's coin choice, for the
   * coin's price, or for an exchange rate. The card is incomplete while any wait. Absent when none.
   */
  waiting: Schema.optionalKey(
    Schema.Struct({ coin: Schema.Number, price: Schema.Number, rate: Schema.Number }),
  ),
  /** ['USD'] when no USD rate to `currency` is known today: prices and values are null (#787). */
  missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
});
export type CryptoCoinDetail = Wire<typeof CryptoCoinDetail>;
