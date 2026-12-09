// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiResponse } from '@/app/test/api-response';

const api = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: api }));

import { useCurrencyConversion } from './useCurrencyConversion';

type Item = { amount: number; currency: string; date: string | null };

/** The server's answer: each item converted by `rates[currency:day]`, `missing` where none. */
const serverAnswers = (rates: Record<string, number>) =>
  vi.fn(async (_url: string, body: { items: Item[] }) =>
    apiResponse({
      targetCurrency: 'USD',
      results: body.items.map(item => {
        const rate = rates[`${item.currency}:${item.date ?? ''}`];
        return rate === undefined
          ? { converted: null, rate: null, source: 'test', missing: true }
          : { converted: Math.round(item.amount * rate * 100) / 100, rate, source: 'test', missing: false };
      }),
    }),
  );

describe('useCurrencyConversion', () => {
  it("uses the server's converted amount of each record at its own day, and leaves out a currency with no rate", async () => {
    const early = { amount: 100, currencyValue: 'ILS', dateValue: '2026-10-03' };
    const late = { amount: 100, currencyValue: 'ILS', dateValue: '2026-10-16T00:00:00.000Z' };
    const unknown = { amount: 100, currencyValue: 'XTS', dateValue: '2026-10-16' };
    api.post.mockImplementation(
      serverAnswers({ 'ILS:2026-10-03': 0.26, 'ILS:2026-10-16': 0.32 }),
    );

    const { result } = renderHook(() => useCurrencyConversion([early, late, unknown], 'USD'));

    await waitFor(() => expect(result.current.convert(100, 'ILS', early.dateValue)).toBe(26));
    expect(result.current.convert(100, 'ILS', late.dateValue)).toBe(32);
    expect(result.current.convert(100, 'XTS', unknown.dateValue)).toBe(0);
    // The page can name what it left out, so a smaller sum is never read as the whole.
    expect(result.current.unrated).toEqual(['XTS']);
    expect(result.current.convert(100, 'USD', late.dateValue)).toBe(100);
    expect(result.current.convert(-1.005, 'USD', late.dateValue)).toBe(-1.01);
    // A row already in the target rounds once too: 1.005 is 1.01, as in the report.
    expect(result.current.convert(1.005, 'USD', late.dateValue)).toBe(1.01);
    const sent = api.post.mock.calls.at(-1)?.[1] as { items: Item[]; targetCurrency: string };
    expect(sent.targetCurrency).toBe('USD');
    expect(sent.items).toEqual(
      expect.arrayContaining([
        { amount: 100, currency: 'ILS', date: '2026-10-03' },
        { amount: 100, currency: 'ILS', date: '2026-10-16' },
        { amount: 100, currency: 'XTS', date: '2026-10-16' },
      ]),
    );
  });

  it('reads a blank currency as the target and a padded code as the code itself', async () => {
    const blank = { amount: 5, currencyValue: '  ', dateValue: '2026-10-03' };
    const padded = { amount: 5, currencyValue: ' usdt ', dateValue: '2026-10-03' };
    api.post.mockImplementation(serverAnswers({}));

    const { result } = renderHook(() => useCurrencyConversion([blank, padded], 'USD'));

    await waitFor(() => expect(result.current.unrated).toEqual(['USDT']));
    expect(result.current.convert(5, '  ', blank.dateValue)).toBe(5);
    expect(result.current.convert(5, ' usdt ', padded.dateValue)).toBe(0);
  });

  it('does no arithmetic of its own: the answer of the server is the amount', async () => {
    const record = { amount: 0.1234, currencyValue: 'ILS', dateValue: '2026-10-03' };
    api.post.mockImplementation(serverAnswers({ 'ILS:2026-10-03': 0.26 }));

    const { result } = renderHook(() => useCurrencyConversion([record], 'USD'));

    await waitFor(() => expect(result.current.convert(0.1234, 'ILS', record.dateValue)).toBe(0.03));
    // An amount the server was not asked about is not guessed.
    expect(result.current.convert(7, 'ILS', record.dateValue)).toBe(0);
  });

  it('sends thousands of amounts in chunks the server can read, and every one is answered', async () => {
    const records = Array.from({ length: 4500 }, (_, index) => ({
      amount: index + 1,
      currencyValue: 'ILS',
      dateValue: '2026-10-03',
    }));
    api.post.mockReset();
    api.post.mockImplementation(serverAnswers({ 'ILS:2026-10-03': 0.5 }));

    const { result } = renderHook(() => useCurrencyConversion(records, 'USD'));

    await waitFor(() => expect(result.current.convert(4500, 'ILS', '2026-10-03')).toBe(2250));
    expect(api.post).toHaveBeenCalledTimes(3);
    expect(result.current.convert(1, 'ILS', '2026-10-03')).toBe(0.5);
    expect(result.current.unrated).toEqual([]);
  });

  it('never shows an answer asked in another currency after the target changes', async () => {
    const record = { amount: 10, currencyValue: 'ILS', dateValue: '2026-10-03' };
    api.post.mockReset();
    api.post.mockImplementation(serverAnswers({ 'ILS:2026-10-03': 2 }));
    const { result, rerender } = renderHook(
      ({ target }: { target: string }) => useCurrencyConversion([record], target),
      { initialProps: { target: 'USD' } },
    );
    await waitFor(() => expect(result.current.convert(10, 'ILS', record.dateValue)).toBe(20));

    api.post.mockReset();
    api.post.mockReturnValue(new Promise(() => {}));
    rerender({ target: 'EUR' });

    expect(result.current.convert(10, 'ILS', record.dateValue)).toBe(0);
  });

  it('never counts a foreign amount at face value, while loading or after a failed request (#646)', async () => {
    const record = { amount: 100, currencyValue: 'AED', dateValue: '2026-10-16' };
    let fail: (error: Error) => void = () => {};
    api.post.mockReset();
    api.post.mockReturnValue(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );

    const { result } = renderHook(() => useCurrencyConversion([record], 'ILS'));

    expect(result.current.convert(100, 'AED', record.dateValue)).toBe(0);
    fail(new Error('rates down'));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(result.current.convert(100, 'AED', record.dateValue)).toBe(0);
    expect(result.current.convert(100, 'ILS', record.dateValue)).toBe(100);
  });

  it('asks for the latest rate for a date typed in another shape, so one bad date breaks nothing', async () => {
    const typed = { amount: 10, currencyValue: 'EUR', dateValue: '13/10/2026' };
    api.post.mockReset();
    api.post.mockImplementation(serverAnswers({ 'EUR:': 1.1 }));

    const { result } = renderHook(() => useCurrencyConversion([typed], 'USD'));

    await waitFor(() => expect(result.current.convert(10, 'EUR', typed.dateValue)).toBe(11));
    expect(api.post).toHaveBeenLastCalledWith('/exchange-rates/convert', {
      targetCurrency: 'USD',
      items: [{ amount: 10, currency: 'EUR', date: null }],
    });
  });

  it('names the missing currencies of a subset only, so an old row does not blank the period shown', async () => {
    const old = { amount: 5, currencyValue: 'XTS', dateValue: '2026-01-05' };
    const shown = { amount: 5, currencyValue: 'ILS', dateValue: '2026-10-03' };
    api.post.mockReset();
    api.post.mockImplementation(serverAnswers({ 'ILS:2026-10-03': 0.26 }));

    const { result } = renderHook(() => useCurrencyConversion([old, shown], 'USD'));

    await waitFor(() => expect(result.current.unrated).toEqual(['XTS']));
    expect(result.current.unratedIn([shown])).toEqual([]);
    expect(result.current.unratedIn([old, shown])).toEqual(['XTS']);
  });
});
