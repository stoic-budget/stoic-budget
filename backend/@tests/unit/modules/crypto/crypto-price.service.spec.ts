import type { Mock } from 'vitest';
import { EffectRuntime } from '@/common/effect/effect-runtime';
import { COINGECKO_IDS as IDS } from '@/modules/crypto/crypto.constants';
import {
  CryptoPriceService,
  PriceUnavailableError,
} from '@/modules/crypto/crypto-price.service';

interface InsertedRow {
  coingeckoId: string;
  usd: string;
  priceDate: string;
}

/** Captures what the service would have written, so caching can be asserted on. */
const createRepoMock = () => {
  const inserted: InsertedRow[] = [];
  const repo = {
    inserted,
    findOne: vi.fn().mockResolvedValue(null),
    createQueryBuilder: vi.fn(() => ({
      insert: vi.fn().mockReturnThis(),
      into: vi.fn().mockReturnThis(),
      values: vi.fn((rows: InsertedRow | InsertedRow[]) => {
        inserted.push(...(Array.isArray(rows) ? rows : [rows]));
        return {
          orIgnore: vi.fn().mockReturnThis(),
          execute: vi.fn().mockResolvedValue({ raw: [] }),
        };
      }),
    })),
  };
  return repo;
};

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => body,
  } as unknown as Response;
}

function errorResponse(status: number, headers: Record<string, string> = {}): Response {
  return {
    ok: false,
    status,
    headers: new Headers(headers),
    json: async () => ({}),
  } as unknown as Response;
}

const DAY_MS = 86_400_000;
/** Inside the free tier's 365 days, whenever the suite runs. */
const RECENT = new Date(Date.now() - 30 * DAY_MS);
const RECENT_NEXT = new Date(RECENT.getTime() + DAY_MS);
const RECENT_AFTER = new Date(RECENT.getTime() + 2 * DAY_MS);
/** Older than the free tier serves: it answers 401 for it (#692). */
const OLD = new Date(Date.now() - 800 * DAY_MS);

describe('CryptoPriceService', () => {
  let repo: ReturnType<typeof createRepoMock>;
  let service: CryptoPriceService;
  let fetchMock: Mock;

  beforeEach(() => {
    repo = createRepoMock();
    service = new CryptoPriceService(repo as never, new EffectRuntime());
    fetchMock = vi.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('primeHistoricalPrices', () => {
    it('costs one request per asset, not one per date', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({
          prices: [
            [Date.UTC(2026, 0, 1), 100],
            [Date.UTC(2026, 0, 2), 110],
            [Date.UTC(2026, 0, 3), 120],
          ],
        }),
      );

      await service.primeHistoricalPrices(
        IDS,
        ['ETH', 'USDT', 'ETH'],
        RECENT,
        RECENT_AFTER,
      );

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(repo.inserted).toHaveLength(6);
    });

    it('caches one price per day when the provider answers hourly', async () => {
      // Windows shorter than 90 days come back hourly; the day must not be stored
      // once per hour, or the first row written would decide the day arbitrarily.
      fetchMock.mockResolvedValue(
        jsonResponse({
          prices: [
            [Date.UTC(2026, 0, 1, 0), 100],
            [Date.UTC(2026, 0, 1, 6), 105],
            [Date.UTC(2026, 0, 1, 18), 108],
            [Date.UTC(2026, 0, 2, 0), 200],
          ],
        }),
      );

      await service.primeHistoricalPrices(IDS, ['ETH'], RECENT, RECENT_NEXT);

      expect(repo.inserted.map(row => row.usd)).toEqual(['100', '200']);
    });

    it('skips an asset it cannot price at all', async () => {
      await service.primeHistoricalPrices(IDS, ['SCAMCOIN'], new Date(), new Date());

      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('the free tier\'s 365 days (#692)', () => {
    it('asks only for the part of the window the free tier serves', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ prices: [] }));

      await service.primeHistoricalPrices(IDS, ['ETH'], OLD, new Date());

      const from = Number(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('from'));
      expect(from * 1000).toBeGreaterThan(Date.now() - 365 * DAY_MS);
    });

    it('does not ask for a window wholly older than the free tier serves', async () => {
      await service.primeHistoricalPrices(IDS, ['ETH'], OLD, new Date(OLD.getTime() + DAY_MS));

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('answers no price for an old date without asking', async () => {
      await expect(service.getUsdPrice(IDS, 'ETH', OLD)).resolves.toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('still serves an old date it has cached', async () => {
      repo.findOne.mockResolvedValue({ usd: '1500' });

      await expect(service.getUsdPrice(IDS, 'ETH', OLD)).resolves.toBe(1500);
    });

    it('takes a 401 as a refusal, not as "no price"', async () => {
      fetchMock.mockResolvedValue(errorResponse(401));

      await expect(service.getUsdPrice(IDS, 'ETH', RECENT)).rejects.toBeInstanceOf(
        PriceUnavailableError,
      );
    });

    it('asks once per sync cycle for a date the provider has no price for, then again', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      fetchMock.mockResolvedValue(errorResponse(404));

      await expect(service.getUsdPrice(IDS, 'ETH', RECENT)).resolves.toBeNull();
      await expect(service.getUsdPrice(IDS, 'ETH', RECENT)).resolves.toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // The next cron sync, six hours on: the day may be priced by now.
      vi.setSystemTime(Date.now() + 6 * 60 * 60 * 1000 + 1);
      fetchMock.mockResolvedValue(jsonResponse({ market_data: { current_price: { usd: 3100 } } }));
      await expect(service.getUsdPrice(IDS, 'ETH', RECENT)).resolves.toBe(3100);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('getUsdPrice', () => {
    it('returns null for an asset absent from the price table', async () => {
      await expect(service.getUsdPrice(IDS, 'SCAMCOIN', new Date())).resolves.toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('serves a cached date without calling the provider', async () => {
      repo.findOne.mockResolvedValue({ usd: '4117.28' });

      await expect(service.getUsdPrice(IDS, 'ETH', RECENT)).resolves.toBe(4117.28);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('throws rather than reporting no price when the provider rate-limits us', async () => {
      // Returning null here is what silently dropped transfers: the caller cannot
      // tell "this asset has no price" from "we were not allowed to ask".
      fetchMock.mockResolvedValue(errorResponse(429, { 'retry-after': '60' }));

      await expect(service.getUsdPrice(IDS, 'ETH', RECENT)).rejects.toBeInstanceOf(
        PriceUnavailableError,
      );
    });

    it('gives up immediately when told to wait longer than a sync should hold', async () => {
      fetchMock.mockResolvedValue(errorResponse(429, { 'retry-after': '60' }));

      await expect(service.getUsdPrice(IDS, 'ETH', RECENT)).rejects.toThrow();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('retries a short refusal and keeps the price it eventually gets', async () => {
      vi.useFakeTimers();
      fetchMock
        .mockResolvedValueOnce(errorResponse(429, { 'retry-after': '1' }))
        .mockResolvedValueOnce(jsonResponse({ market_data: { current_price: { usd: 3999.5 } } }));

      const price = service.getUsdPrice(IDS, 'ETH', RECENT);
      await vi.advanceTimersByTimeAsync(1_000);

      await expect(price).resolves.toBe(3999.5);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('retries a server error with backoff before giving up', async () => {
      vi.useFakeTimers();
      fetchMock.mockResolvedValue(errorResponse(503));

      const price = service.getUsdPrice(IDS, 'ETH', RECENT);
      const assertion = expect(price).rejects.toBeInstanceOf(PriceUnavailableError);
      await vi.advanceTimersByTimeAsync(10_000);

      await assertion;
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('treats a 404 as an answer: this coin has no price for that date', async () => {
      fetchMock.mockResolvedValue(errorResponse(404));

      await expect(service.getUsdPrice(IDS, 'ETH', RECENT)).resolves.toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('returns null when the provider answers without a price for the date', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ market_data: {} }));

      await expect(service.getUsdPrice(IDS, 'ETH', RECENT)).resolves.toBeNull();
    });
  });

  describe('getCurrentUsdPrices', () => {
    const ETH_PRICE = 2486.72;
    const LAST_KNOWN = '2400.5';

    it('prices from the answer and stores today\'s price', async () => {
      fetchMock.mockImplementation(
        async () => new Response(JSON.stringify({ ethereum: { usd: ETH_PRICE } }), { status: 200 }),
      );

      await expect(service.getCurrentUsdPrices(IDS, ['eth'])).resolves.toEqual({ ETH: ETH_PRICE });
      expect(String(fetchMock.mock.calls[0][0])).toContain('simple/price?ids=ethereum');
      expect(repo.inserted).toEqual([expect.objectContaining({ coingeckoId: 'ethereum', usd: String(ETH_PRICE) })]);
    });

    it('falls back to the last known price instead of failing the dashboard', async () => {
      // The summary endpoint runs on page load; a stale value beats an error page.
      fetchMock.mockImplementation(
        async () => new Response('{}', { status: 429, headers: { 'retry-after': '60' } }),
      );
      repo.findOne.mockResolvedValue({ usd: LAST_KNOWN });

      await expect(service.getCurrentUsdPrices(IDS, ['ETH'])).resolves.toEqual({
        ETH: Number(LAST_KNOWN),
      });
      // The free tier is asked once: no retry on a rate limit.
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('falls back to the last known price when CoinGecko cannot be reached', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));
      repo.findOne.mockResolvedValue({ usd: LAST_KNOWN });

      await expect(service.getCurrentUsdPrices(IDS, ['ETH'])).resolves.toEqual({
        ETH: Number(LAST_KNOWN),
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('says from which day a stand-in price is, and not for one stored today (#696)', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));
      repo.findOne
        .mockResolvedValueOnce({ usd: LAST_KNOWN, priceDate: '2026-11-21' })
        .mockResolvedValueOnce({ usd: '150', priceDate: '2026-11-30' });

      await expect(service.getCurrentUsdQuotes(IDS, ['ETH', 'BTC'])).resolves.toEqual({
        ETH: { price: Number(LAST_KNOWN), asOf: '2026-11-21' },
        BTC: { price: 150, asOf: null },
      });
    });

    describe('when CoinGecko does not answer', () => {
      const silentFetch = (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)),
        );

      beforeEach(() => {
        repo.findOne.mockResolvedValue({ usd: LAST_KNOWN });
        vi.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
      });

      it('gives up after five seconds and shows the last known price', async () => {
        fetchMock.mockImplementation(silentFetch);

        const pending = service.getCurrentUsdPrices(IDS, ['ETH']);
        await vi.advanceTimersByTimeAsync(4_999);
        let settled = false;
        void pending.then(() => {
          settled = true;
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        await expect(pending).resolves.toEqual({ ETH: Number(LAST_KNOWN) });
      });

      it('is not asked again for ten minutes, then is', async () => {
        fetchMock.mockImplementation(silentFetch);
        const first = service.getCurrentUsdPrices(IDS, ['ETH']);
        await vi.advanceTimersByTimeAsync(5_000);
        await first;

        await expect(service.getCurrentUsdPrices(IDS, ['ETH', 'BTC'])).resolves.toEqual({
          ETH: Number(LAST_KNOWN),
          BTC: Number(LAST_KNOWN),
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);

        fetchMock.mockImplementation(
          async () => new Response(JSON.stringify({ ethereum: { usd: ETH_PRICE } }), { status: 200 }),
        );
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        await expect(service.getCurrentUsdPrices(IDS, ['ETH'])).resolves.toEqual({ ETH: ETH_PRICE });
        expect(fetchMock).toHaveBeenCalledTimes(2);
      });

      it('does not ask for a day\'s price either while CoinGecko is skipped', async () => {
        fetchMock.mockImplementation(silentFetch);
        const first = service.getCurrentUsdPrices(IDS, ['ETH']);
        await vi.advanceTimersByTimeAsync(5_000);
        await first;
        repo.findOne.mockResolvedValue(null);

        await expect(service.getUsdPrice(IDS, 'ETH', RECENT)).rejects.toBeInstanceOf(
          PriceUnavailableError,
        );
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });

      it('leaves CoinGecko alone after a day\'s price got no answer at all', async () => {
        fetchMock.mockRejectedValue(new TypeError('fetch failed'));
        repo.findOne.mockResolvedValue(null);

        const pending = expect(service.getUsdPrice(IDS, 'ETH', RECENT)).rejects.toBeInstanceOf(
          PriceUnavailableError,
        );
        await vi.runAllTimersAsync();
        await pending;
        const asked = fetchMock.mock.calls.length;

        repo.findOne.mockResolvedValue({ usd: LAST_KNOWN });
        await expect(service.getCurrentUsdPrices(IDS, ['ETH'])).resolves.toEqual({
          ETH: Number(LAST_KNOWN),
        });
        expect(fetchMock).toHaveBeenCalledTimes(asked);
      });

      it('asks again on the next load after a rate limit, which is an answer', async () => {
        fetchMock.mockImplementation(async () => new Response('{}', { status: 429 }));

        await service.getCurrentUsdPrices(IDS, ['ETH']);
        await service.getCurrentUsdPrices(IDS, ['ETH']);
        expect(fetchMock).toHaveBeenCalledTimes(2);
      });
    });

    it('uses the last known price for a coin the answer leaves out', async () => {
      fetchMock.mockImplementation(async () => new Response('{}', { status: 200 }));
      repo.findOne.mockResolvedValue({ usd: LAST_KNOWN });

      await expect(service.getCurrentUsdPrices(IDS, ['ETH'])).resolves.toEqual({
        ETH: Number(LAST_KNOWN),
      });
    });
  });

  it('asks for a window that contains the requested day', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ prices: [] }));

    const from = RECENT;
    const to = new Date(from.getTime() + DAY_MS);
    await service.primeHistoricalPrices(IDS, ['ETH'], from, to);

    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain(`from=${Math.floor(from.getTime() / 1000)}`);
    expect(url).toContain(`to=${Math.floor(to.getTime() / 1000)}`);
  });
});
