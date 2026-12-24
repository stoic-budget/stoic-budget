/**
 * Which coin a ticker means, and how often CoinGecko is asked to find out. CoinGecko is a
 * stubbed `fetch`; the coins, ids and prices are invented.
 */
import { EffectRuntime } from '@/common/effect/effect-runtime';
import { CryptoCoinsService } from '../../../../src/modules/crypto/crypto-coins.service';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
const tooMany = () => new Response('{}', { status: 429 });

/** One TON in the invented top 250, which must still not be taken for the exchanges' TON. */
const TOP = [
  { id: 'bnb-coin-one', symbol: 'bnb', name: 'Bnb One', market_cap_rank: 4, current_price: 600 },
  { id: 'ton-top-coin', symbol: 'ton', name: 'Ton Top', market_cap_rank: 90, current_price: 2 },
];
const SEARCH = {
  coins: [
    {
      id: 'renamed-coin-one',
      symbol: 'grm',
      name: 'Grm (prev. Ton Coin)',
      market_cap_rank: 37,
      large: 'https://coin-images.coingecko.com/renamed.png',
    },
    { id: 'grm-other', symbol: 'grms', name: 'Grms Other', market_cap_rank: null },
  ],
};

function build(answer: (url: URL) => Response) {
  const calls: string[] = [];
  global.fetch = (async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(`${url.pathname}${url.search}`);
    return answer(url);
  }) as typeof fetch;
  const store = new Map<string, unknown>();
  const cache = {
    get: async (key: string) => store.get(key),
    set: async (key: string, value: unknown) => {
      store.set(key, value);
    },
  };
  const repo = { find: vi.fn(async () => []), findOne: vi.fn(async () => null) };
  const prices = { currentUsdQuotesById: vi.fn(async () => ({})) };
  const service = new CryptoCoinsService(
    repo as never,
    cache as never,
    prices as never,
    new EffectRuntime(),
  );
  return { service, calls, store };
}

const markets = (calls: string[]) => calls.filter(call => call.startsWith('/api/v3/coins/markets'));

describe('CryptoCoinsService', () => {
  it('matches a ticker the top 250 has once, and never TON, even with one TON there', async () => {
    const { service } = build(url =>
      url.pathname.endsWith('/coins/markets') ? json(TOP) : json({}),
    );

    const resolved = await service.resolve('ws-1', ['BNB', 'TON']);

    expect(resolved.ids).toMatchObject({ BNB: 'bnb-coin-one' });
    expect(resolved.ids.TON).toBeUndefined();
    expect(resolved.unknown).toEqual(['TON']);
  });

  it('asks about TON without reading the top 250 at all', async () => {
    const { service, calls } = build(() => json(TOP));

    expect(await service.resolve('ws-1', ['TON'])).toMatchObject({ unknown: ['TON'], pending: [] });
    expect(calls).toEqual([]);
  });

  it('remembers a refused top 250 for a few minutes instead of asking on every read', async () => {
    const { service, calls } = build(() => tooMany());

    expect((await service.resolve('ws-1', ['BNB'])).pending).toEqual(['BNB']);
    expect((await service.resolve('ws-1', ['BNB'])).pending).toEqual(['BNB']);

    expect(markets(calls)).toHaveLength(1);
  });

  it('falls back to the last list without asking again after a refusal', async () => {
    const { service, calls, store } = build(() => tooMany());
    store.set('crypto-coins:top250:last:v1', [
      { id: 'bnb-coin-one', symbol: 'BNB', name: 'Bnb One', marketCapRank: 4, usdPrice: 600 },
    ]);

    expect((await service.resolve('ws-1', ['BNB'])).ids.BNB).toBe('bnb-coin-one');
    expect((await service.resolve('ws-1', ['BNB'])).ids.BNB).toBe('bnb-coin-one');

    expect(markets(calls)).toHaveLength(1);
  });

  it('finds a renamed coin by its name, with its own ticker, and caches the answer', async () => {
    const { service, calls, store } = build(url =>
      url.pathname.endsWith('/search') ? json(SEARCH) : json({}),
    );

    const first = await service.search('ws-1', 'TON', 'ton coin');
    const second = await service.search('ws-1', 'TON', 'Ton Coin ');

    expect(first.candidates.map(coin => [coin.id, coin.symbol])).toEqual([
      ['renamed-coin-one', 'GRM'],
      ['grm-other', 'GRMS'],
    ]);
    expect(second).toEqual(first);
    // One search, and no top 250: a name search costs one call at most.
    expect(calls).toEqual(['/api/v3/search?query=ton%20coin']);
    // The logo's address is kept, so the dialog's icons cost no API call.
    expect(store.get('crypto-coins:image:v1:renamed-coin-one')).toBe(
      'https://coin-images.coingecko.com/renamed.png',
    );
  });

  it('answers a name nobody matched with no candidates rather than an error', async () => {
    const { service } = build(() => json({ coins: [] }));

    expect((await service.search('ws-1', 'TON', 'nothing like it')).candidates).toEqual([]);
  });

  it('says the lookup is unavailable when the name search is refused', async () => {
    const { service } = build(() => tooMany());

    await expect(service.search('ws-1', 'TON', 'ton coin')).rejects.toMatchObject({ status: 503 });
  });

  it('answers a ticker search CoinGecko found nothing for the same way from its cache', async () => {
    // The top 250 is refused and the search answers 404: nothing to offer either time.
    const { service, calls } = build(url =>
      url.pathname.endsWith('/search') ? new Response('{}', { status: 404 }) : tooMany(),
    );

    await expect(service.search('ws-1', 'ZZQ')).rejects.toMatchObject({ status: 503 });
    await expect(service.search('ws-1', 'ZZQ')).rejects.toMatchObject({ status: 503 });
    expect(calls.filter(call => call.startsWith('/api/v3/search'))).toHaveLength(1);
  });

  it('keeps the ticker search symbol-exact, one-letter tickers included', async () => {
    const { service } = build(url =>
      url.pathname.endsWith('/search')
        ? json({
            coins: [
              { id: 'single-letter-coin', symbol: 's', name: 'Ess', market_cap_rank: 70 },
              { id: 'sand-coin', symbol: 'sand', name: 'Sand', market_cap_rank: 80 },
            ],
          })
        : json([]),
    );

    const found = await service.search('ws-1', 's');

    expect(found.ticker).toBe('S');
    expect(found.candidates.map(coin => coin.id)).toEqual(['single-letter-coin']);
  });
});
