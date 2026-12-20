// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiResponse } from '@/app/test/api-response';
import { renderHookWithQuery } from '@/app/test/query-wrapper';
import { usePickTransactionPayee } from './usePickTransactionPayee';

const api = vi.hoisted(() => ({ put: vi.fn() }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }));
const offerAction = vi.hoisted(() => vi.fn());

vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('./offer-action-toast', () => ({ offerAction }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/i18n', () => ({
  // Every string is its own key, with a count placeholder where the real one has it.
  useIntlayer: () =>
    new Proxy(
      {},
      {
        get: (_target, key) => ({
          value: key === 'joinStartsCounting' ? 'joinStartsCounting {count}' : String(key),
        }),
      },
    ),
}));

const SHOP = { payeeId: 'payee-coffee-shop' };
const SHOP_NAME = 'Coffee Shop';
const moved = apiResponse({
  id: 'tx-second-address',
  payee: { id: SHOP.payeeId, name: SHOP_NAME },
  categoryId: null,
  categorySource: null,
});
const startsCounting = (count: number) =>
  new AxiosError('Conflict', '409', undefined, undefined, {
    status: 409,
    statusText: 'Conflict',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { error: { code: 'CRYPTO_ADDRESS_STARTS_COUNTING', params: { count } } },
  });

const pickShop = () => {
  const onPicked = vi.fn();
  const { result } = renderHookWithQuery(() =>
    usePickTransactionPayee('tx-second-address', 'failed', onPicked),
  );
  act(() => result.current.pick(SHOP, SHOP_NAME));
  return onPicked;
};
const bodyOf = (call: number) => api.put.mock.calls[call]?.[1];
type Offer = { message: string; applyLabel: string; onApply: () => void };
const offered = () => offerAction.mock.calls[0]?.[0] as Offer;

describe('usePickTransactionPayee', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('moves the row at once when no address joins a payee that counts', async () => {
    api.put.mockResolvedValueOnce(moved);
    const onPicked = pickShop();

    await waitFor(() => expect(onPicked).toHaveBeenCalled());
    expect(bodyOf(0)).toEqual({ ...SHOP, countTransfers: undefined });
    expect(offerAction).not.toHaveBeenCalled();
  });

  it('asks before the row takes its address into a payee that counts, and joins on "Join and count"', async () => {
    api.put.mockRejectedValueOnce(startsCounting(1)).mockResolvedValueOnce(moved);
    const onPicked = pickShop();

    await waitFor(() => expect(offerAction).toHaveBeenCalled());
    expect(offered()).toMatchObject({ message: 'joinStartsCounting 1', applyLabel: 'joinAndCount' });
    expect(onPicked).not.toHaveBeenCalled();

    act(() => offered().onApply());
    await waitFor(() => expect(onPicked).toHaveBeenCalled());
    expect(bodyOf(1)).toEqual({ ...SHOP, countTransfers: true });
  });

  it('asks with no number when no past transfer would change, and leaves the row on dismiss', async () => {
    api.put.mockRejectedValueOnce(startsCounting(0));
    const onPicked = pickShop();

    await waitFor(() => expect(offerAction).toHaveBeenCalled());
    expect(offered().message).toBe('joinStartsCountingNone');
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(onPicked).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
