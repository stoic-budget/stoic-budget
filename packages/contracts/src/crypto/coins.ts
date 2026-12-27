import * as Schema from 'effect/Schema';
import type { Wire } from '../common/wire';

/** One coin a ticker may mean, as CoinGecko lists it. */
export const CryptoCoinCandidate = Schema.Struct({
  /** CoinGecko's id: what `PUT /crypto/coins/:ticker` takes. */
  id: Schema.String,
  symbol: Schema.String,
  name: Schema.String,
  /** Place by market cap; null for a coin CoinGecko does not rank. */
  marketCapRank: Schema.NullOr(Schema.Number),
  /** Today's price in USD; null when CoinGecko gave none. */
  usdPrice: Schema.NullOr(Schema.Number),
});
export type CryptoCoinCandidate = Wire<typeof CryptoCoinCandidate>;

/**
 * `GET /crypto/coins/search?ticker=`: the coins with exactly this ticker, the largest
 * first. `builtIn` tickers are priced already and cannot be chosen; `chosen` is the
 * coin this workspace uses for the ticker, picked or saved from the top 250.
 */
export const CryptoCoinSearchResult = Schema.Struct({
  ticker: Schema.String,
  builtIn: Schema.Boolean,
  chosen: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
  candidates: Schema.Array(CryptoCoinCandidate),
});
export type CryptoCoinSearchResult = Wire<typeof CryptoCoinSearchResult>;

/** `PUT /crypto/coins/:ticker`: the coin now used, and how many waiting rows were booked. */
export const CryptoCoinChoice = Schema.Struct({
  ticker: Schema.String,
  coingeckoId: Schema.String,
  name: Schema.String,
  booked: Schema.Number,
});
export type CryptoCoinChoice = Wire<typeof CryptoCoinChoice>;
