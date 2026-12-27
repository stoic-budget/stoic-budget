import { Effect, Schema } from 'effect';
import { HttpClientResponse } from 'effect/http';
import type { EffectRuntime } from '../../common/effect/effect-runtime';
import { describeHttpFailure, getWith } from '../../common/effect/http-json';
import type { UnreachableHosts } from '../../common/effect/unreachable-hosts';

export const COINGECKO_API = 'https://api.coingecko.com/api/v3';
const TIMEOUT_MS = 8_000;

/** One coin as the price source lists it. */
export interface GeckoCoin {
  id: string;
  /** Upper case. */
  symbol: string;
  name: string;
  marketCapRank: number | null;
  usdPrice: number | null;
  /** The logo's address on CoinGecko's image host, when the list carried one. */
  image?: string;
}

/** Where a coin's logo address is kept once a list carried it (`CoinLists`, `CryptoIconsService`). */
export const coinImageKey = (id: string): string => `crypto-coins:image:v1:${id}`;

const Num = Schema.optional(Schema.NullOr(Schema.Number));

/** `/coins/markets`: the coins by market cap, with today's price. */
const MarketsAnswer = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    symbol: Schema.String,
    name: Schema.String,
    market_cap_rank: Num,
    current_price: Num,
    image: Schema.optional(Schema.NullOr(Schema.String)),
  }),
);

/** `/search`: coins whose name or ticker matched, fuzzily. */
const SearchAnswer = Schema.Struct({
  coins: Schema.optional(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        symbol: Schema.String,
        name: Schema.String,
        market_cap_rank: Num,
        large: Schema.optional(Schema.NullOr(Schema.String)),
        thumb: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
});

/** `/coins/{id}`: only who the coin is. */
const CoinAnswer = Schema.Struct({ id: Schema.String, symbol: Schema.String, name: Schema.String });

const finite = (value: number | null | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** What a lookup came back with: the answer, "there is none" (404), or "not now". */
export type Lookup<A> = A | null | 'unavailable';

/**
 * The coin lists CoinGecko serves, asked once each: the free tier answers about
 * five calls a minute, and every caller falls back (a cache, "ask the user",
 * "try later") rather than waiting for it.
 */
export class CoinGeckoCoins {
  constructor(
    private readonly effects: EffectRuntime,
    private readonly unreachable: UnreachableHosts,
    private readonly warn: (message: string) => void,
  ) {}

  /** The first 250 coins by market cap. */
  async top(): Promise<Lookup<GeckoCoin[]>> {
    const answer = await this.get(
      `${COINGECKO_API}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1`,
      MarketsAnswer,
    );
    if (answer === null || answer === 'unavailable') return answer;
    return answer.map(coin => ({
      id: coin.id,
      symbol: coin.symbol.toUpperCase(),
      name: coin.name,
      marketCapRank: finite(coin.market_cap_rank),
      usdPrice: finite(coin.current_price),
      ...(coin.image ? { image: coin.image } : {}),
    }));
  }

  /** Coins whose ticker is exactly `ticker`, from the fuzzy search; no prices. */
  async search(ticker: string): Promise<Lookup<GeckoCoin[]>> {
    const found = await this.searchByName(ticker);
    if (found === null || found === 'unavailable') return found;
    return found.filter(coin => coin.symbol === ticker);
  }

  /**
   * Coins the fuzzy search matched by name or ticker, each with its own ticker; no prices.
   * How a renamed coin is found: Toncoin is GRAM on CoinGecko, while files still say TON.
   */
  async searchByName(query: string): Promise<Lookup<GeckoCoin[]>> {
    const answer = await this.get(
      `${COINGECKO_API}/search?query=${encodeURIComponent(query)}`,
      SearchAnswer,
    );
    if (answer === null || answer === 'unavailable') return answer;
    return (answer.coins ?? []).map(coin => {
      const image = coin.large ?? coin.thumb;
      return {
        id: coin.id,
        symbol: coin.symbol.toUpperCase(),
        name: coin.name,
        marketCapRank: finite(coin.market_cap_rank),
        usdPrice: null,
        ...(image ? { image } : {}),
      };
    });
  }

  /** Who the coin with this id is; null when the price source has no such coin. */
  async coin(id: string): Promise<Lookup<{ id: string; symbol: string; name: string }>> {
    const query = 'localization=false&tickers=false&market_data=false&community_data=false';
    const answer = await this.get(
      `${COINGECKO_API}/coins/${encodeURIComponent(id)}?${query}&developer_data=false&sparkline=false`,
      CoinAnswer,
    );
    if (answer === null || answer === 'unavailable') return answer;
    return { id: answer.id, symbol: answer.symbol.toUpperCase(), name: answer.name };
  }

  private get<A>(url: string, schema: Schema.Codec<A, unknown>): Promise<Lookup<A>> {
    if (this.unreachable.skips(url)) return Promise.resolve('unavailable');
    const warn = this.warn;
    const path = new URL(url).pathname;
    return this.effects.run<Lookup<A>, never>(
      getWith(url, { timeout: TIMEOUT_MS, headers: { accept: 'application/json' } }, response =>
        Effect.gen(function* () {
          if (response.status === 404) return null;
          if (response.status < 200 || response.status >= 300) {
            // 429 included: a rate limit says nothing about the coin.
            warn(`CoinGecko ${path} returned ${response.status}`);
            return 'unavailable' as const;
          }
          return yield* HttpClientResponse.schemaBodyJson(schema)(response);
        }),
      ).pipe(
        Effect.catch(error =>
          Effect.sync(() => {
            this.unreachable.failed(url, error);
            warn(`CoinGecko ${path} failed: ${describeHttpFailure(error)}`);
            return 'unavailable' as const;
          }),
        ),
      ),
    );
  }
}
