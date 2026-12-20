// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiResponse } from '@/app/test/api-response';
import { renderWithQuery } from '@/app/test/query-wrapper';
import type { CryptoTransaction } from '../hooks/useCrypto';
import { NameAddressDialog } from './NameAddressDialog';

const api = vi.hoisted(() => ({ put: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('react-hot-toast', () => {
  const toastFn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: toastFn };
});

const PAYEE_NAME = 'Corner Coffee';
const STARTING = 3;

const labels = {
  name: 'Name address',
  rename: 'Rename address',
  field: 'Name',
  hint: 'Only this exact address gets the name.',
  failed: 'Could not save the name',
  startsCounting:
    'This address will start counting as income or spending. Past transfers that change: {count}. Count them?',
  startsCountingNone: 'This address will start counting as income or spending.',
  joinAndCount: 'Join and count',
  save: 'Save',
  cancel: 'Cancel',
};

const transfer: CryptoTransaction = {
  id: 'tx-second-address',
  date: '2026-10-07T12:00:00',
  walletId: 'w1',
  walletLabel: 'Example wallet',
  walletAddress: '0xc0ffee000000000000000000000000000000aaaa',
  walletChainName: 'Ethereum',
  direction: 'out',
  asset: 'USDT',
  cryptoAmount: '4.2',
  amount: 4.2,
  currency: 'EUR',
  counterparty: '0xc0ffee000000000000000000000000000000bbbb',
  addressName: null,
  txHash: null,
};

/** What the backend answers when the name is a payee whose rule would start counting the address. */
const startsCounting = (count = STARTING) =>
  new AxiosError('Conflict', '409', undefined, undefined, {
    status: 409,
    statusText: 'Conflict',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { error: { code: 'CRYPTO_ADDRESS_STARTS_COUNTING', params: { count } } },
  });

const nameIt = () => {
  const onClose = vi.fn();
  renderWithQuery(<NameAddressDialog transaction={transfer} onClose={onClose} labels={labels} />);
  fireEvent.change(screen.getByLabelText(labels.field), { target: { value: PAYEE_NAME } });
  fireEvent.click(screen.getByRole('button', { name: labels.save }));
  return onClose;
};

const question = labels.startsCounting.replace('{count}', String(STARTING));
const bodyOf = (call: number) => api.put.mock.calls[call]?.[1];

describe('NameAddressDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('names the address at once when nothing would start counting', async () => {
    api.put.mockResolvedValueOnce(apiResponse({ payeeId: 'p1', name: PAYEE_NAME }));
    const onClose = nameIt();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(bodyOf(0)).toEqual({ name: PAYEE_NAME, countTransfers: undefined });
    expect(screen.queryByText(question)).toBeNull();
  });

  it('asks how many past transfers would start counting, then joins and counts them', async () => {
    api.put
      .mockRejectedValueOnce(startsCounting())
      .mockResolvedValueOnce(apiResponse({ payeeId: 'p1', name: PAYEE_NAME }));
    const onClose = nameIt();

    expect(await screen.findByText(question)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: labels.joinAndCount }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(bodyOf(1)).toEqual({ name: PAYEE_NAME, countTransfers: true });
  });

  it('asks even when no past transfer would change: later ones will count', async () => {
    api.put.mockRejectedValueOnce(startsCounting(0));
    nameIt();

    expect(await screen.findByText(labels.startsCountingNone)).toBeTruthy();
    expect(screen.getByRole('button', { name: labels.joinAndCount })).toBeTruthy();
  });

  it('leaves the address unnamed on Cancel: there is no joining without counting', async () => {
    api.put.mockRejectedValueOnce(startsCounting());
    const onClose = nameIt();
    expect(await screen.findByText(question)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: labels.cancel }));

    expect(onClose).toHaveBeenCalled();
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /without counting/i })).toBeNull();
  });

  it('asks again from the start once the name is edited', async () => {
    api.put.mockRejectedValueOnce(startsCounting());
    nameIt();
    expect(await screen.findByText(question)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(labels.field), { target: { value: 'Another shop' } });

    expect(screen.queryByText(question)).toBeNull();
    expect(screen.getByRole('button', { name: labels.save })).toBeTruthy();
  });
});
