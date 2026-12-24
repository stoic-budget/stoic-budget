import { createHash } from 'node:crypto';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import { Effect, Schema } from 'effect';
import { HttpClientResponse } from 'effect/http';
import { EffectRuntime } from '../../common/effect/effect-runtime';
import { contentTypeOf, getWith } from '../../common/effect/http-json';
import { UnreachableHosts } from '../../common/effect/unreachable-hosts';
import { COINGECKO_IDS } from './crypto.constants';
import { coinImageKey } from './crypto-coin-gecko';

/** CoinGecko `/coins/markets`: only the logo is read. */
const MarketsResponse = Schema.Array(Schema.Struct({ image: Schema.optional(Schema.String) }));

export type CryptoIconResult =
  | { status: 'ok'; body: Buffer; contentType: string }
  | { status: 'invalid' }
  | { status: 'missing' }
  | { status: 'unavailable' };

type CachedIcon = { contentType: string; body: string } | { miss: true };

const COINGECKO_API = 'https://api.coingecko.com/api/v3';
/** Where CoinGecko serves the logos themselves; nothing else is ever fetched. */
const IMAGE_HOSTS = new Set(['assets.coingecko.com', 'coin-images.coingecko.com']);

/** A logo changes about never, a missing one may appear when a coin is listed. */
const HIT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 4000;
const MAX_BYTES = 128 * 1024;
/** One letter too: exchanges list S, U and A. */
const TICKER_PATTERN = /^[A-Za-z0-9.$]{1,20}$/;
const ID_PATTERN = /^[a-z0-9_-]{1,100}$/;

/**
 * Rasters only. An SVG from an untrusted origin can carry script, and this
 * response is served from our own origin.
 */
const ALLOWED_CONTENT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

/**
 * The real logo of a coin, fetched from CoinGecko and cached.
 *
 * Nothing about the logos is kept in the repository: a coin we can price is a
 * coin whose logo we can fetch, so a ticker added to `COINGECKO_IDS` — or a coin a
 * workspace picked — arrives with its mark and never needs a file committed or
 * refreshed. The logo is found by the coin's id only: a built-in ticker's own id, or
 * the id the page sends. A ticker alone is never searched for, since one ticker can
 * mean several coins (TON) and the logo would be another coin's. Without an id, or for
 * an id CoinGecko does not know, it answers 404 and the page keeps the monogram.
 *
 * Going through the API rather than letting the browser hit CoinGecko keeps the
 * CSP at `img-src 'self'` and hides the reader's IP, the same way vendor icons do.
 */
@Injectable()
export class CryptoIconsService {
  private readonly logger = new Logger(CryptoIconsService.name);
  /** A logo host that did not answer is left alone for a while, so the page's icons fail at once. */
  private readonly unreachable = new UnreachableHosts();

  constructor(
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
    private readonly effects: EffectRuntime,
  ) {}

  async fetchIcon(rawAsset: string, coinId?: string): Promise<CryptoIconResult> {
    const ticker = rawAsset.trim().toUpperCase();
    // Validated before any egress: the id only ever becomes a query value on a fixed
    // host, never a host of its own.
    if (!TICKER_PATTERN.test(ticker) || (coinId !== undefined && !ID_PATTERN.test(coinId))) {
      return { status: 'invalid' };
    }
    const id = coinId ?? COINGECKO_IDS[ticker];
    if (!id) return { status: 'missing' };

    // v2: v1 was keyed by ticker, and a disputed ticker may hold another coin's logo there.
    const cacheKey = `crypto-icon:v2:${createHash('sha256').update(id).digest('hex')}`;
    const cached = await this.readCache(cacheKey);
    if (cached) {
      return 'miss' in cached
        ? { status: 'missing' }
        : {
            status: 'ok',
            body: Buffer.from(cached.body, 'base64'),
            contentType: cached.contentType,
          };
    }

    const result = await this.fetchUpstream(id);
    if (result.status === 'ok') {
      await this.writeCache(
        cacheKey,
        { contentType: result.contentType, body: result.body.toString('base64') },
        HIT_TTL_MS,
      );
    } else if (result.status === 'missing') {
      await this.writeCache(cacheKey, { miss: true }, MISS_TTL_MS);
    }
    // 'unavailable' is deliberately not cached: a rate limit today should not
    // hide the logo for a month.
    return result;
  }

  private async fetchUpstream(id: string): Promise<CryptoIconResult> {
    const imageUrl = await this.imageUrl(id);
    if (imageUrl === null) {
      return { status: 'missing' };
    }
    if (imageUrl === 'unavailable') {
      return { status: 'unavailable' };
    }
    return this.download(imageUrl);
  }

  /**
   * The logo's address: kept from a list the coin was in (the top 250, a search), which
   * costs no API call, or asked for by the id.
   */
  private async imageUrl(id: string): Promise<string | null | 'unavailable'> {
    try {
      const kept = await this.cacheManager.get<string>(coinImageKey(id));
      if (kept) return kept;
    } catch {
      // Asked for instead.
    }
    const data = await this.getJson(
      `${COINGECKO_API}/coins/markets?vs_currency=usd&ids=${encodeURIComponent(id)}`,
      MarketsResponse,
    );
    if (data === 'unavailable') {
      return 'unavailable';
    }
    return data?.[0]?.image ?? null;
  }

  private async download(url: string): Promise<CryptoIconResult> {
    // The address comes from CoinGecko's answer, so it is checked against the
    // hosts that serve the logos before anything is fetched from it.
    let host: string;
    try {
      host = new URL(url).hostname;
    } catch {
      return { status: 'missing' };
    }
    if (!IMAGE_HOSTS.has(host)) {
      this.logger.warn(`Crypto icon rejected: host_${host}`);
      return { status: 'missing' };
    }

    const logger = this.logger;
    if (this.unreachable.skips(url)) return { status: 'unavailable' };
    return this.effects.run<CryptoIconResult, never>(
      getWith(url, { timeout: TIMEOUT_MS }, response =>
        Effect.gen(function* () {
          if (response.status === 404) {
            return { status: 'missing' } as const;
          }
          if (response.status < 200 || response.status >= 300) {
            logger.warn(`Crypto icon request failed: http_${response.status}`);
            return { status: 'unavailable' } as const;
          }
          const contentType = contentTypeOf(response);
          if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
            logger.warn(`Crypto icon rejected: content_type_${contentType || 'none'}`);
            return { status: 'unavailable' } as const;
          }
          const body = Buffer.from(yield* response.arrayBuffer);
          if (body.byteLength === 0 || body.byteLength > MAX_BYTES) {
            logger.warn(`Crypto icon rejected: size_${body.byteLength}`);
            return { status: 'unavailable' } as const;
          }
          return { status: 'ok', body, contentType } as const;
        }),
      ).pipe(
        Effect.catch(error => Effect.sync(() => ({ status: this.networkFailure(url, error) }))),
      ),
    );
  }

  private getJson<A>(
    url: string,
    schema: Schema.Codec<A, unknown>,
  ): Promise<A | null | 'unavailable'> {
    const logger = this.logger;
    if (this.unreachable.skips(url)) return Promise.resolve('unavailable');
    return this.effects.run<A | null | 'unavailable', never>(
      getWith(url, { timeout: TIMEOUT_MS, headers: { accept: 'application/json' } }, response =>
        Effect.gen(function* () {
          if (response.status === 404) {
            return null;
          }
          if (response.status < 200 || response.status >= 300) {
            // 429 included: the free tier is small, and the caller must not cache a
            // rate limit as "this coin has no logo".
            logger.warn(`CoinGecko icon lookup failed: http_${response.status}`);
            return 'unavailable' as const;
          }
          return yield* HttpClientResponse.schemaBodyJson(schema)(response);
        }),
      ).pipe(Effect.catch(error => Effect.sync(() => this.networkFailure(url, error)))),
    );
  }

  private networkFailure(url: string, error: { readonly _tag: string }): 'unavailable' {
    this.unreachable.failed(url, error);
    this.logger.warn(
      `Crypto icon request failed: ${
        error._tag === 'TimeoutError'
          ? 'timeout'
          : error._tag === 'SchemaError'
            ? 'unexpected_body'
            : 'network'
      }`,
    );
    return 'unavailable';
  }

  private async readCache(key: string): Promise<CachedIcon | null> {
    try {
      return (await this.cacheManager.get<CachedIcon>(key)) ?? null;
    } catch {
      return null;
    }
  }

  private async writeCache(key: string, value: CachedIcon, ttlMs: number): Promise<void> {
    try {
      await this.cacheManager.set(key, value, ttlMs);
    } catch {
      // A cache outage only costs a repeated upstream request.
    }
  }
}
