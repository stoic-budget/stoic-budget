import * as Schema from 'effect/Schema';
import {
  CryptoCoinParams,
  CryptoCoinSearchQuery,
  CryptoHoldingParams,
  CryptoIconQuery,
  ManualHoldingBody,
} from '../../../src/contracts';

/**
 * Exchanges list coins with a one-letter ticker (S, U, A). The coin picker must be able to
 * search for one and choose its coin; a manual holding still needs two letters.
 */
const accepts = (schema: Schema.Codec<unknown, unknown>, value: unknown) =>
  Schema.decodeUnknownExit(schema)(value)._tag === 'Success';

describe('one-letter tickers', () => {
  it('can be searched for and chosen', () => {
    expect(accepts(CryptoCoinSearchQuery, { ticker: 'S' })).toBe(true);
    expect(accepts(CryptoCoinParams, { ticker: 'S' })).toBe(true);
  });

  it('are still refused as a manual holding, and an empty ticker everywhere', () => {
    expect(accepts(ManualHoldingBody, { asset: 'S', amount: '1' })).toBe(false);
    expect(accepts(CryptoHoldingParams, { asset: 'S' })).toBe(false);
    expect(accepts(CryptoCoinSearchQuery, { ticker: '' })).toBe(false);
    expect(accepts(CryptoCoinParams, { ticker: 'S/../x' })).toBe(false);
  });

  it('search by name takes 2 to 50 characters', () => {
    expect(accepts(CryptoCoinSearchQuery, { ticker: 'TON', name: 'ton coin' })).toBe(true);
    expect(accepts(CryptoCoinSearchQuery, { ticker: 'TON', name: 'x' })).toBe(false);
    expect(accepts(CryptoCoinSearchQuery, { ticker: 'TON', name: 'x'.repeat(51) })).toBe(false);
  });

  it('an icon takes only a CoinGecko id', () => {
    expect(accepts(CryptoIconQuery, { id: 'the-open-network' })).toBe(true);
    expect(accepts(CryptoIconQuery, { id: '../x' })).toBe(false);
  });
});
