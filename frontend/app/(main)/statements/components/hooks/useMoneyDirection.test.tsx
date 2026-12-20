// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useMoneyDirection } from './useMoneyDirection';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () =>
    new Proxy({}, { get: (_, key: string) => ({ value: key, toString: () => key }) }),
}));
vi.mock('@/app/lib/query-fn-schema', () => ({ apiQueryDecoded: vi.fn(async () => []) }));

describe('useMoneyDirection', () => {
  it('tells the sender only when the money came in', async () => {
    const send = vi.fn(async () => undefined);
    const { result } = renderHook(() => useMoneyDirection(true, [], []));

    await result.current.submit(send)({ draft: 'one' });
    expect(send).toHaveBeenLastCalledWith({ draft: 'one' });

    act(() => result.current.setDirection('in'));
    await result.current.submit(send)({ draft: 'two' });
    expect(send).toHaveBeenLastCalledWith({ draft: 'two', direction: 'in' });
  });

  it('adds the income categories after the spending ones once money in is chosen', async () => {
    const spending = [{ id: 'food', name: 'Food' }];
    const { result } = renderHook(() => useMoneyDirection(true, spending, []));
    expect(result.current.categories).toEqual(spending);
    expect(result.current.createText).toBeNull();

    act(() => result.current.setDirection('in'));
    expect(result.current.createText).toBe('createIn');
    expect(result.current.titleIn).toBe('titleIn');
  });
});
