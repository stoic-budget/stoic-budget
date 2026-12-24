/**
 * The coin card's price history: how often it asks CoinGecko. A year request that never answers
 * must not hold the card longer than the wait, and must not be sent again while it still runs.
 * Invented coin and prices; the store is empty, so the whole year is missing.
 */
import {
  coinPriceHistory,
  HISTORY_WAIT_MS,
} from '../../../../src/modules/crypto/crypto-coin-history';

function memoryCache() {
  const store = new Map<string, unknown>();
  return {
    store,
    get: vi.fn(async (key: string) => store.get(key)),
    set: vi.fn(async (key: string, value: unknown) => void store.set(key, value)),
  };
}

const query = {
  workspaceId: 'ws-coin-history',
  asset: 'QHX',
  coinId: 'qhx-coin',
  currency: 'USD',
  todayPrice: 3,
};

function deps(primeHistoricalPrices: () => Promise<void>) {
  const cache = memoryCache();
  return {
    cache,
    deps: {
      prices: { primeHistoricalPrices: vi.fn(primeHistoricalPrices) } as never,
      priceRepo: { find: vi.fn(async () => []) } as never,
      cache: cache as never,
      // The card's currency is USD, the prices' own: no rate is looked up.
      exchangeRates: {} as never,
      warn: vi.fn(),
    },
  };
}

describe('the coin card history', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stops waiting for a silent CoinGecko after the wait, and does not ask again while it runs', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const silent = new Promise<void>(() => undefined);
    const { deps: d } = deps(() => silent);

    const first = coinPriceHistory(d, { ...query, coinId: 'qhx-silent' });
    await vi.advanceTimersByTimeAsync(HISTORY_WAIT_MS);
    const { history } = await first;

    expect(history.status).toBe('unavailable');
    // Today still has the holdings row's price; the days before are gaps, never zero.
    expect(history.points.at(-1)?.price).toBe(3);
    expect(history.points.slice(0, -1).every(point => point.price === null)).toBe(true);

    const again = coinPriceHistory(d, { ...query, coinId: 'qhx-silent' });
    await vi.advanceTimersByTimeAsync(HISTORY_WAIT_MS);
    await again;
    expect(d.prices.primeHistoricalPrices).toHaveBeenCalledTimes(1);
  });

  it('sends one request when two cards of the same coin open at once', async () => {
    let answer: () => void = () => undefined;
    const { deps: d, cache } = deps(() => new Promise<void>(resolve => (answer = resolve)));

    const both = Promise.all([
      coinPriceHistory(d, { ...query, coinId: 'qhx-twice' }),
      coinPriceHistory(d, { ...query, coinId: 'qhx-twice' }),
    ]);
    await vi.waitFor(() => expect(d.prices.primeHistoricalPrices).toHaveBeenCalled());
    answer();
    const answers = await both;

    expect(answers.map(item => item.history.status)).toEqual(['ready', 'ready']);
    expect(d.prices.primeHistoricalPrices).toHaveBeenCalledTimes(1);
    expect([...cache.store.keys()].some(key => key.includes('loaded'))).toBe(true);
  });

  it('opens without history when CoinGecko answers something that is not a price list', async () => {
    const { deps: d, cache } = deps(async () => {
      throw new SyntaxError('Unexpected token < in JSON');
    });

    const { history } = await coinPriceHistory(d, { ...query, coinId: 'qhx-html' });

    expect(history.status).toBe('unavailable');
    expect(d.warn).toHaveBeenCalledWith(expect.stringContaining('qhx-html'));
    // Refused for a while: the next open does not ask.
    expect([...cache.store.keys()].some(key => key.includes('refused'))).toBe(true);
    await coinPriceHistory(d, { ...query, coinId: 'qhx-html' });
    expect(d.prices.primeHistoricalPrices).toHaveBeenCalledTimes(1);
  });

  it('lets a card that read the cache just before the answer join it, then forgets it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { deps: d, cache } = deps(async () => undefined);

    await coinPriceHistory(d, { ...query, coinId: 'qhx-after' });
    // As if the second card read the cache before the first answer was written, just inside
    // the 30 seconds a finished request still answers.
    cache.store.clear();
    await vi.advanceTimersByTimeAsync(29_999);
    await coinPriceHistory(d, { ...query, coinId: 'qhx-after' });
    expect(d.prices.primeHistoricalPrices).toHaveBeenCalledTimes(1);

    // Past them, with the answer gone from the cache too, the coin is asked again.
    await vi.advanceTimersByTimeAsync(2);
    cache.store.clear();
    await coinPriceHistory(d, { ...query, coinId: 'qhx-after' });
    expect(d.prices.primeHistoricalPrices).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['answered', async () => undefined, 'ready'],
    [
      'refused',
      async () => {
        throw new Error('HTTP 429');
      },
      'unavailable',
    ],
  ] as const)('remembers a coin it %s in the cache, after the request itself is forgotten', async (_, prime, status) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { deps: d } = deps(prime);
    const coinId = `qhx-kept-${status}`;

    await coinPriceHistory(d, { ...query, coinId });
    await vi.advanceTimersByTimeAsync(31_000);
    const { history } = await coinPriceHistory(d, { ...query, coinId });

    expect(history.status).toBe(status);
    expect(d.prices.primeHistoricalPrices).toHaveBeenCalledTimes(1);
  });
});
