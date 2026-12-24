import type { Mock } from 'vitest';
import { CryptoIconsService } from '../../../../src/modules/crypto/crypto-icons.service';
import { EffectRuntime } from '@/common/effect/effect-runtime';

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

function build(fetchImpl: Mock) {
  const store = new Map<string, unknown>();
  const cache = {
    get: vi.fn(async (key: string) => store.get(key)),
    set: vi.fn(async (key: string, value: unknown) => {
      store.set(key, value);
    }),
  };
  // The HTTP client passes a URL object; the mocks match on the string.
  global.fetch = ((input: string | URL, init?: RequestInit) =>
    fetchImpl(String(input), init)) as unknown as typeof fetch;
  return { service: new CryptoIconsService(cache as never, new EffectRuntime()), cache, store };
}

// Real Responses: the HTTP client reads headers and body the standard way.
const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

const image = (contentType = 'image/png', body: Buffer = PNG) =>
  new Response(new Uint8Array(body), { status: 200, headers: { 'content-type': contentType } });

describe('CryptoIconsService', () => {
  it('fetches the logo of a coin we price', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('/coins/markets')
        ? json([{ image: 'https://coin-images.coingecko.com/coins/1/large/bitcoin.png' }])
        : image(),
    );
    const { service } = build(fetchMock as Mock);

    const result = await service.fetchIcon('btc');

    expect(result).toMatchObject({ status: 'ok', contentType: 'image/png' });
    expect(fetchMock.mock.calls[0][0]).toContain('ids=bitcoin');
  });

  it('answers the second call from the cache, without touching the network', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('/coins/markets')
        ? json([{ image: 'https://coin-images.coingecko.com/coins/1/large/bitcoin.png' }])
        : image(),
    );
    const { service } = build(fetchMock as Mock);

    await service.fetchIcon('BTC');
    const calls = fetchMock.mock.calls.length;
    const again = await service.fetchIcon('BTC');

    expect(again.status).toBe('ok');
    expect(fetchMock).toHaveBeenCalledTimes(calls);
  });

  it('never searches a ticker outside the built-in list: TON could be another coin', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('/search')
        ? json({ coins: [{ symbol: 'ton', large: 'https://coin-images.coingecko.com/other.png' }] })
        : image(),
    );
    const { service } = build(fetchMock as Mock);

    expect((await service.fetchIcon('TON')).status).toBe('missing');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches the logo of the coin the page names by id, whatever the ticker says', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('/coins/markets')
        ? json([{ image: 'https://coin-images.coingecko.com/coins/9/large/renamed.png' }])
        : image(),
    );
    const { service } = build(fetchMock as Mock);

    const result = await service.fetchIcon('TON', 'renamed-coin-one');

    expect(result.status).toBe('ok');
    expect(fetchMock.mock.calls[0][0]).toContain('ids=renamed-coin-one');
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe(
      'https://coin-images.coingecko.com/coins/9/large/renamed.png',
    );
  });

  it('takes the logo address a coin list already carried, without an API call', async () => {
    const fetchMock = vi.fn(async () => image());
    const { service, store } = build(fetchMock as Mock);
    store.set('crypto-coins:image:v1:renamed-coin-one', 'https://coin-images.coingecko.com/r.png');

    expect((await service.fetchIcon('GRM', 'renamed-coin-one')).status).toBe('ok');
    expect(fetchMock.mock.calls.map(call => call[0])).toEqual([
      'https://coin-images.coingecko.com/r.png',
    ]);
  });

  it('keeps one logo per coin: two tickers for one id share it, one ticker for two ids does not', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('/coins/markets')
        ? json([{ image: `https://coin-images.coingecko.com/${new URL(url).searchParams.get('ids')}.png` }])
        : image(),
    );
    const { service, store } = build(fetchMock as Mock);

    await service.fetchIcon('TON', 'coin-one');
    await service.fetchIcon('TON', 'coin-two');
    const keys = [...store.keys()].filter(key => key.startsWith('crypto-icon:'));
    expect(keys).toHaveLength(2);
    expect(keys.every(key => key.startsWith('crypto-icon:v2:'))).toBe(true);
  });

  it('takes a one-letter ticker with its coin id', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('/coins/markets')
        ? json([{ image: 'https://coin-images.coingecko.com/s.png' }])
        : image(),
    );
    const { service } = build(fetchMock as Mock);

    expect((await service.fetchIcon('S', 'single-letter-coin')).status).toBe('ok');
  });

  it('refuses to fetch an image from anywhere but the price source', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('/coins/markets')
        ? json([{ image: 'https://evil.example.com/logo.png' }])
        : image(),
    );
    const { service } = build(fetchMock as Mock);

    const result = await service.fetchIcon('BTC');

    expect(result.status).toBe('missing');
    expect(
      fetchMock.mock.calls.some(call => new URL(String(call[0])).hostname === 'evil.example.com'),
    ).toBe(false);
  });

  it('rejects anything that is not a raster image', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('/coins/markets')
        ? json([{ image: 'https://coin-images.coingecko.com/coins/1/large/bitcoin.png' }])
        : image('image/svg+xml'),
    );
    const { service } = build(fetchMock as Mock);

    // An SVG from another origin can carry script, and we serve this from ours.
    expect((await service.fetchIcon('BTC')).status).toBe('unavailable');
  });

  it('does not take a rate limit for "this coin has no logo"', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 429 }));
    const { service, store } = build(fetchMock as Mock);

    expect((await service.fetchIcon('BTC')).status).toBe('unavailable');
    expect(store.size).toBe(0);
  });

  it('leaves CoinGecko alone for a while after it did not answer, then asks again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const fetchMock = vi.fn(async () => {
        throw new TypeError('fetch failed');
      });
      const { service } = build(fetchMock as Mock);

      expect((await service.fetchIcon('BTC')).status).toBe('unavailable');
      const asked = fetchMock.mock.calls.length;
      expect((await service.fetchIcon('ETH')).status).toBe('unavailable');
      expect(fetchMock).toHaveBeenCalledTimes(asked);

      vi.setSystemTime(Date.now() + 10 * 60_000);
      await service.fetchIcon('ETH');
      expect(fetchMock.mock.calls.length).toBeGreaterThan(asked);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks again after a rate limit, which is an answer', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 429 }));
    const { service } = build(fetchMock as Mock);

    await service.fetchIcon('BTC');
    await service.fetchIcon('ETH');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('turns away anything that is not a ticker before any request', async () => {
    const fetchMock = vi.fn();
    const { service } = build(fetchMock as Mock);

    expect((await service.fetchIcon('../../etc/passwd')).status).toBe('invalid');
    expect((await service.fetchIcon('BTC', '../coins/x')).status).toBe('invalid');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
