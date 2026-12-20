// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiResponse } from '@/app/test/api-response';
import { renderHookWithQuery } from '@/app/test/query-wrapper';
import { useAskingMerge } from './useAskToJoin';

const api = vi.hoisted(() => ({ post: vi.fn() }));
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

const MERGE = { targetId: 'payee-coffee-shop', sourceIds: ['payee-corner-cafe'] };
const startsCounting = (count: number) =>
  new AxiosError('Conflict', '409', undefined, undefined, {
    status: 409,
    statusText: 'Conflict',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { error: { code: 'CRYPTO_ADDRESS_STARTS_COUNTING', params: { count } } },
  });

const mergeCafe = () => {
  const onMerged = vi.fn();
  const { result } = renderHookWithQuery(() => useAskingMerge('failed'));
  act(() => result.current.merge(MERGE, onMerged));
  return onMerged;
};
const bodyOf = (call: number) => api.post.mock.calls[call]?.[1];
type Offer = { message: string; applyLabel: string; dismissLabel: string; onApply: () => void };
const offered = () => offerAction.mock.calls[0]?.[0] as Offer;

describe('useAskingMerge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('merges at once when no address joins a payee that counts', async () => {
    api.post.mockResolvedValueOnce(apiResponse({}));
    const onMerged = mergeCafe();

    await waitFor(() => expect(onMerged).toHaveBeenCalled());
    expect(api.post.mock.calls[0]?.[0]).toBe(`/payees/${MERGE.targetId}/merge`);
    expect(bodyOf(0)).toEqual({ sourceIds: MERGE.sourceIds, countTransfers: undefined });
    expect(offerAction).not.toHaveBeenCalled();
  });

  it('asks before the payee brings its address into a payee that counts, and merges on "Join and count"', async () => {
    api.post.mockRejectedValueOnce(startsCounting(2)).mockResolvedValueOnce(apiResponse({}));
    const onMerged = mergeCafe();

    await waitFor(() => expect(offerAction).toHaveBeenCalled());
    expect(offered()).toMatchObject({
      message: 'joinStartsCounting 2',
      applyLabel: 'joinAndCount',
      dismissLabel: 'cancel',
    });
    expect(onMerged).not.toHaveBeenCalled();

    act(() => offered().onApply());
    await waitFor(() => expect(onMerged).toHaveBeenCalled());
    expect(bodyOf(1)).toEqual({ sourceIds: MERGE.sourceIds, countTransfers: true });
  });

  it('asks with no number when no past transfer would change, and merges nothing on Cancel', async () => {
    api.post.mockRejectedValueOnce(startsCounting(0));
    const onMerged = mergeCafe();

    await waitFor(() => expect(offerAction).toHaveBeenCalled());
    expect(offered().message).toBe('joinStartsCountingNone');
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(onMerged).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('shows any other failure as an error', async () => {
    api.post.mockRejectedValueOnce(new Error('offline'));
    const onMerged = mergeCafe();

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(offerAction).not.toHaveBeenCalled();
    expect(onMerged).not.toHaveBeenCalled();
  });
});
