import { describe, expect, it, vi } from 'vitest';
import { noteMissingRate } from '../../../../src/common/utils/currency.util';
import { ForecastRates } from '../../../../src/modules/forecast/forecast-currency';

/** A currency with no rate counts at face value and is named for its workspace (#787). */
describe('ForecastRates', () => {
  const rates = (rate: number | null) => ({ getRateOrNull: vi.fn(async () => rate) });

  it('converts at the rate when there is one, and names nothing', async () => {
    const forecast = new ForecastRates(rates(0.5));
    const result = await (async () => {
      forecast.begin();
      const amount = await forecast.convert(10, 'usd', 'EUR', 'ws-1');
      return { amount, ...forecast.finish() };
    })();

    expect(result).toEqual({ amount: 5 });
  });

  it('counts a currency without a rate as it is, and names it once', async () => {
    const forecast = new ForecastRates(rates(null));
    const result = await (async () => {
      forecast.begin();
      const amount = await forecast.convert(10, 'xts', 'EUR', 'ws-1');
      await forecast.convert(3, 'XTS', 'EUR', 'ws-1');
      return { amount, ...forecast.finish() };
    })();

    expect(result).toEqual({ amount: 10, missingRates: ['XTS'] });
  });

  it('names the currencies the dashboard commitments counted at face value too', async () => {
    const forecast = new ForecastRates(rates(null));
    const result = await (async () => {
      forecast.begin();
      await forecast.convert(10, 'XTS', 'EUR', 'ws-1');
      // What DashboardService.getCommitments does for a bill without a rate.
      await Promise.resolve().then(() => noteMissingRate('xau'));
      return forecast.finish();
    })();

    expect(result).toEqual({ missingRates: ['XAU', 'XTS'] });
  });

  it('keeps each of two forecasts of one workspace at once to its own names', async () => {
    // A slow lookup, so the two calls overlap.
    const slow = { getRateOrNull: vi.fn(() => new Promise<null>(resolve => setTimeout(() => resolve(null), 10))) };
    const forecast = new ForecastRates(slow);
    const run = async (currency: string | null) => {
      forecast.begin();
      if (currency) await forecast.convert(10, currency, 'EUR', 'ws-1');
      // The one without a currency finishes last, after the others noted theirs.
      await new Promise(resolve => setTimeout(resolve, currency ? 5 : 40));
      return forecast.finish();
    };

    const [first, second, third] = await Promise.all([run('XTS'), run('XTS'), run(null)]);

    expect(first).toEqual({ missingRates: ['XTS'] });
    expect(second).toEqual({ missingRates: ['XTS'] });
    expect(third).toEqual({});
  });

  it('reads an empty currency as the one converted to, and names a code that is not a currency', async () => {
    const getRateOrNull = vi.fn(async (from: string) => (from === 'USDT' ? null : 2));
    const forecast = new ForecastRates({ getRateOrNull });
    const result = await (async () => {
      forecast.begin();
      const empty = await forecast.convert(10, '', 'EUR', 'ws-1');
      const odd = await forecast.convert(3, 'usdt', 'EUR', 'ws-1');
      return { empty, odd, ...forecast.finish() };
    })();

    // Empty is in the workspace's own currency: no lookup, no rate gap; USDT is named.
    expect(result).toEqual({ empty: 10, odd: 3, missingRates: ['USDT'] });
    expect(getRateOrNull).toHaveBeenCalledTimes(1);
  });
});
