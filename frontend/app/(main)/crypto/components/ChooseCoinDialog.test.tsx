// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiResponse } from '@/app/test/api-response';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { ChooseCoinDialog } from './ChooseCoinDialog';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: api, apiBaseUrl: '/api/v1' }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('react-hot-toast', () => {
  const toastFn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: toastFn };
});

/** Invented coins: the one CoinGecko lists for the ticker, and the renamed one found by name. */
const TOKAMAK = {
  id: 'other-ton-coin',
  symbol: 'TON',
  name: 'Other Ton Coin',
  marketCapRank: 908,
  usdPrice: 0.0000032,
};
const RENAMED = {
  id: 'renamed-coin-one',
  symbol: 'GRM',
  name: 'Grm (prev. Ton Coin)',
  marketCapRank: 37,
  usdPrice: 1.52,
};
const result = (candidates: unknown[]) =>
  apiResponse({ ticker: 'TON', builtIn: false, chosen: null, candidates });

const refused = (status: number, code: string, params?: Record<string, string>) =>
  new AxiosError('Refused', String(status), undefined, undefined, {
    status,
    statusText: 'Refused',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { error: { code, params } },
  });

const open = () => {
  const onClose = vi.fn();
  renderWithQuery(<ChooseCoinDialog ticker="TON" onClose={onClose} />);
  return onClose;
};
const useButton = () => screen.getByRole('button', { name: 'Use this coin' });

describe('ChooseCoinDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows what tells the coins apart and preselects none, not even the only one', async () => {
    api.get.mockResolvedValueOnce(result([TOKAMAK]));
    open();

    const option = await screen.findByRole('radio');
    const row = option.closest('label') as HTMLElement;
    expect(within(row).getByText('Other Ton Coin')).toBeTruthy();
    expect(within(row).getByText(/TON · #908/)).toBeTruthy();
    // A sub-cent price keeps its digits (#1714).
    expect(within(row).getByText('$0.0000032')).toBeTruthy();
    expect(within(row).getByRole('img', { hidden: true })).toHaveAttribute(
      'src',
      '/api/v1/crypto/icon/TON?id=other-ton-coin',
    );
    expect(option).not.toBeChecked();
    expect(useButton()).toBeDisabled();
  });

  it('finds a renamed coin by name on submit, asks, and sends the confirmation only after yes', async () => {
    api.get.mockResolvedValueOnce(result([TOKAMAK])).mockResolvedValueOnce(result([RENAMED]));
    api.put
      .mockRejectedValueOnce(
        refused(400, 'CRYPTO_COIN_TICKER_MISMATCH', { name: RENAMED.name, symbol: 'GRM' }),
      )
      .mockResolvedValueOnce(
        apiResponse({ ticker: 'TON', coingeckoId: RENAMED.id, name: RENAMED.name, booked: 2 }),
      );
    const onClose = open();

    fireEvent.click(await screen.findByRole('button', { name: 'Not in the list' }));
    const field = screen.getByLabelText('Coin name');
    fireEvent.change(field, { target: { value: 'ton coin' } });
    // Typing alone spends nothing of CoinGecko's limit.
    expect(api.get).toHaveBeenCalledTimes(1);
    fireEvent.submit(field.closest('form') as HTMLFormElement);

    fireEvent.click(await screen.findByRole('radio', { name: /Grm \(prev\. Ton Coin\)/ }));
    expect(api.get.mock.calls[1][1]).toMatchObject({ params: { ticker: 'TON', name: 'ton coin' } });
    fireEvent.click(useButton());

    expect(
      await screen.findByText('On CoinGecko this coin is GRM, not TON. Use it anyway?'),
    ).toBeTruthy();
    expect(api.put.mock.calls[0][1]).toEqual({ coingeckoId: RENAMED.id });
    fireEvent.click(screen.getByRole('button', { name: 'Use it anyway' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.put.mock.calls[1][1]).toEqual({ coingeckoId: RENAMED.id, tickerDiffers: true });
  });

  it('changes nothing when the answer is no', async () => {
    api.get.mockResolvedValueOnce(result([RENAMED]));
    api.put.mockRejectedValueOnce(
      refused(400, 'CRYPTO_COIN_TICKER_MISMATCH', { name: RENAMED.name, symbol: 'GRM' }),
    );
    const onClose = open();

    fireEvent.click(await screen.findByRole('radio'));
    fireEvent.click(useButton());
    await screen.findByText(/Use it anyway\?/);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(screen.queryByText(/Use it anyway\?/)).toBeNull();
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says plainly what to do when the ticker is already in use', async () => {
    api.get.mockResolvedValueOnce(result([TOKAMAK]));
    api.put.mockRejectedValueOnce(refused(409, 'CRYPTO_COIN_IN_USE'));
    open();

    fireEvent.click(await screen.findByRole('radio'));
    fireEvent.click(useButton());

    expect((await screen.findByRole('alert')).textContent).toMatch(
      /delete the exchange account and the holding with this ticker first/,
    );
  });

  it('lets the person close when nothing is found by name: the rows keep waiting', async () => {
    api.get.mockResolvedValueOnce(result([])).mockResolvedValueOnce(result([]));
    const onClose = open();

    expect(await screen.findByText(/Search for it by name/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Not in the list' }));
    fireEvent.change(screen.getByLabelText('Coin name'), { target: { value: 'nothing like it' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText(/the rows keep waiting and nothing is lost/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
  });
});
