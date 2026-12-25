import { EffectRuntime } from '@/common/effect/effect-runtime';
import { CurrencyConverter } from '@/modules/exchange-rates/currency-converter';
import { ExchangeRatesService } from '@/modules/exchange-rates/exchange-rates.service';

/** Answers `getRateCurve` from a fixed curve per currency. */
function ratesWithCurves(curves: Record<string, Array<{ date: string; rate: number }>>) {
  return {
    getRateCurve: vi.fn(async (from: string) => curves[from] ?? []),
  } as any;
}

const DATES = ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04'];

describe('CurrencyConverter.loadRange', () => {
  it('holds a rate until the next quote on the curve', async () => {
    const exchangeRates = ratesWithCurves({
      EUR: [
        { date: '2026-03-01', rate: 500 },
        { date: '2026-03-03', rate: 520 },
      ],
    });

    const converter = await CurrencyConverter.loadRange(
      exchangeRates,
      'KZT',
      ['EUR'],
      DATES,
      'ws-1',
    );

    expect(DATES.map(date => converter.convert(1, 'EUR', date))).toEqual([500, 500, 520, 520]);
  });

  it('asks for each currency once, however many days are charted', async () => {
    const exchangeRates = ratesWithCurves({ EUR: [{ date: '2026-03-01', rate: 500 }] });

    await CurrencyConverter.loadRange(exchangeRates, 'KZT', ['EUR', 'EUR'], DATES, 'ws-1');

    expect(exchangeRates.getRateCurve).toHaveBeenCalledTimes(1);
    expect(exchangeRates.getRateCurve).toHaveBeenCalledWith(
      'EUR',
      'KZT',
      '2026-03-01',
      '2026-03-04',
      'ws-1',
    );
  });

  it('leaves days before the first quote unconverted and names the currency', async () => {
    const exchangeRates = ratesWithCurves({ EUR: [{ date: '2026-03-03', rate: 500 }] });

    const converter = await CurrencyConverter.loadRange(
      exchangeRates,
      'KZT',
      ['EUR'],
      DATES,
      'ws-1',
    );

    expect(converter.convert(1, 'EUR', '2026-03-01')).toBe(0);
    expect(converter.convert(1, 'EUR', '2026-03-03')).toBe(500);
    expect(converter.missing).toEqual(['EUR']);
  });

  it('carries the first quote back for a balance, leaving the flow rates as they were', async () => {
    const exchangeRates = ratesWithCurves({
      EUR: [
        { date: '2026-03-02', rate: 500 },
        { date: '2026-03-04', rate: 600 },
      ],
    });

    const flows = await CurrencyConverter.loadRange(exchangeRates, 'KZT', ['EUR'], DATES, 'ws-1');
    const balances = flows.withFirstQuoteCarriedBack();

    // The first quote, not the last, and only on the day before it.
    expect(DATES.map(date => balances.convert(1, 'EUR', date))).toEqual([500, 500, 500, 600]);
    expect(flows.convert(1, 'EUR', '2026-03-01')).toBe(0);
  });

  it('names no currency read at a carried quote: the amount was counted (#1790)', async () => {
    const exchangeRates = ratesWithCurves({ EUR: [{ date: '2026-03-02', rate: 500 }] });

    const flows = await CurrencyConverter.loadRange(exchangeRates, 'KZT', ['EUR'], DATES, 'ws-1');
    const balances = flows.withFirstQuoteCarriedBack();

    expect(balances.convert(1, 'EUR', '2026-03-01')).toBe(500);
    expect(balances.missing).toEqual([]);
    expect(balances.missingFrom).toEqual([]);
    expect(balances.carriedSince('2026-03-01')).toEqual([
      { currency: 'EUR', firstQuote: '2026-03-02' },
    ]);
    expect(balances.carriedSince('2026-03-02')).toEqual([]);
    // A flow that day has no rate, and names it in its own list, not the balances'.
    expect(flows.convert(1, 'EUR', '2026-03-01')).toBe(0);
    expect(flows.missingFrom).toEqual([{ currency: 'EUR', firstDay: '2026-03-01' }]);
    expect(balances.missingFrom).toEqual([]);
  });

  it('keeps the gaps of a converter made with its own apart from the one it came from', async () => {
    const exchangeRates = ratesWithCurves({ EUR: [{ date: '2026-03-02', rate: 500 }] });
    const balances = (
      await CurrencyConverter.loadRange(exchangeRates, 'KZT', ['EUR', 'GBP'], DATES, 'ws-1')
    ).withFirstQuoteCarriedBack();
    const side = balances.withOwnGaps();

    // The same rates, the first quote still carried back.
    expect(side.convert(1, 'EUR', '2026-03-01')).toBe(500);
    expect(side.convert(1, 'GBP', '2026-03-04')).toBe(0);
    expect(side.missing).toEqual(['GBP']);
    expect(balances.missing).toEqual([]);
    expect(balances.carriedSince('2026-03-01')).toEqual([]);
  });

  it('names only the currencies left out on or after a day', async () => {
    const exchangeRates = ratesWithCurves({ EUR: [{ date: '2026-03-03', rate: 500 }] });

    const converter = await CurrencyConverter.loadRange(
      exchangeRates,
      'KZT',
      ['EUR', 'GBP'],
      DATES,
      'ws-1',
    );
    converter.convert(1, 'EUR', '2026-03-01');
    converter.convert(1, 'GBP', '2026-03-01');
    converter.convert(1, 'GBP', '2026-03-04');

    expect(converter.missingSince('2026-03-03')).toEqual([
      { currency: 'GBP', firstDay: '2026-03-01' },
    ]);
    expect(converter.missingFrom.map(gap => gap.currency)).toEqual(['EUR', 'GBP']);
  });

  it('carries nothing back for a currency that has no quote at all', async () => {
    const exchangeRates = ratesWithCurves({});

    const converter = await CurrencyConverter.loadRange(exchangeRates, 'KZT', ['CHF'], DATES, 'ws-1');
    const balances = converter.withFirstQuoteCarriedBack();

    expect(balances.convert(1, 'CHF', '2026-03-04')).toBe(0);
    expect(balances.missing).toEqual(['CHF']);
  });

  it('never asks for a rate from the target to itself', async () => {
    const exchangeRates = ratesWithCurves({});

    const converter = await CurrencyConverter.loadRange(
      exchangeRates,
      'KZT',
      ['KZT'],
      DATES,
      'ws-1',
    );

    expect(exchangeRates.getRateCurve).not.toHaveBeenCalled();
    expect(converter.convert(7, 'KZT', '2026-03-01')).toBe(7);
  });

  it('reports a code that is not a currency as missing instead of guessing 1:1', async () => {
    const exchangeRates = ratesWithCurves({});

    const converter = await CurrencyConverter.loadRange(
      exchangeRates,
      'KZT',
      ['BTC-WALLET'],
      DATES,
      'ws-1',
    );

    expect(exchangeRates.getRateCurve).not.toHaveBeenCalled();
    expect(converter.convert(1, 'BTC-WALLET', '2026-03-01')).toBe(0);
    expect(converter.missing).toEqual(['BTC-WALLET']);
  });
});

/** load and loadRange over the real lookup: the only rate on record is after the days (#787). */
describe('CurrencyConverter.load and loadRange before the first rate', () => {
  const effects = new EffectRuntime();
  afterAll(() => effects.onModuleDestroy());

  const DAYS = ['2026-03-30', '2026-03-31', '2026-04-01'];
  const stored = { baseCurrency: 'XTA', targetCurrency: 'EUR', rate: '2', rateDate: '2026-06-01' };
  const day = (value: unknown) => new Date(value as string).toISOString().slice(0, 10);
  const matches = (where: Record<string, any>) =>
    Object.entries(where).every(([key, expected]) => {
      if (key !== 'rateDate') return (stored as Record<string, unknown>)[key] === expected;
      if (expected?.type === 'lessThanOrEqual') return day(stored.rateDate) <= day(expected.value);
      if (expected?.type === 'moreThan') return day(stored.rateDate) > day(expected.value);
      return day(stored.rateDate) === day(expected);
    });

  it('both leave the amount out and name the currency, on every day', async () => {
    global.fetch = vi.fn(async () => new Response(null, { status: 404 })) as never;
    const repo = {
      find: vi.fn(async ({ where }: any) => (matches(where) ? [stored] : [])),
      findOne: vi.fn(async ({ where }: any) => (matches(where) ? stored : null)),
    };
    const rates = new ExchangeRatesService(
      repo as never,
      { get: vi.fn(async () => undefined), set: vi.fn() } as never,
      { get: vi.fn(() => undefined) } as never,
      effects,
    );

    const single = await CurrencyConverter.load(
      rates,
      'EUR',
      DAYS.map(date => ({ currency: 'XTA', date })),
      'ws-1',
    );
    const range = await CurrencyConverter.loadRange(rates, 'EUR', ['XTA'], DAYS, 'ws-1');

    expect(DAYS.map(date => single.convert(100, 'XTA', date))).toEqual([0, 0, 0]);
    expect(DAYS.map(date => range.convert(100, 'XTA', date))).toEqual([0, 0, 0]);
    expect(single.missing).toEqual(['XTA']);
    expect(range.missing).toEqual(['XTA']);
  });
});

describe('CurrencyConverter.missingFrom', () => {
  it('names each left-out currency with the earliest day that needed a rate', async () => {
    const exchangeRates = {
      getRateOrNull: vi.fn(async () => null),
    } as any;
    const converter = await CurrencyConverter.load(
      exchangeRates,
      'EUR',
      [
        { currency: 'ZZQ', date: '2026-03-09' },
        { currency: 'ZZQ', date: '2026-03-02' },
        { currency: 'ZZP', date: '2026-03-05' },
      ],
      'ws-1',
    );

    converter.convert(5, 'ZZQ', '2026-03-09');
    converter.convert(5, 'ZZQ', '2026-03-02');
    converter.convert(5, 'ZZP', '2026-03-05');

    expect(converter.missingFrom).toEqual([
      { currency: 'ZZP', firstDay: '2026-03-05' },
      { currency: 'ZZQ', firstDay: '2026-03-02' },
    ]);
    expect(converter.missing).toEqual(['ZZP', 'ZZQ']);
  });
});
