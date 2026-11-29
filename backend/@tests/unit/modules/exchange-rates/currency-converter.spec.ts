import { CurrencyConverter } from '@/modules/exchange-rates/currency-converter';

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

  it('names a currency read at a carried quote, so the page can say so', async () => {
    const exchangeRates = ratesWithCurves({ EUR: [{ date: '2026-03-02', rate: 500 }] });

    const flows = await CurrencyConverter.loadRange(exchangeRates, 'KZT', ['EUR'], DATES, 'ws-1');
    const balances = flows.withFirstQuoteCarriedBack();

    balances.convert(1, 'EUR', '2026-03-04');
    expect(balances.missing).toEqual([]);
    balances.convert(1, 'EUR', '2026-03-01');
    expect(balances.missing).toEqual(['EUR']);
    // One list for the page, whichever side read it.
    expect(flows.missing).toEqual(['EUR']);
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
