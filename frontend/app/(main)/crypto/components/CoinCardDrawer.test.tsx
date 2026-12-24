import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cryptoHolding } from '@/app/test/fixtures/contracts';
import type { CryptoCoinDetail } from '../hooks/useCoinCard';
import { CoinCardDrawer } from './CoinCardDrawer';

vi.mock('../hooks/coin-card-store', () => ({
  openCoinCard: vi.fn(),
  useOpenCoinCard: () => 'ZZQ',
}));
vi.mock('@/app/hooks/useWorkspacePermission', () => ({ useWorkspacePermission: () => true }));
// The transaction drawer has its own tests; here it only has to stay closed.
vi.mock('./CryptoTransactionDrawer', () => ({ CryptoTransactionDrawer: () => null }));

const card = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('../hooks/useCoinCard', () => ({ useCoinCard: () => card.value }));

const detail: CryptoCoinDetail = {
  asset: 'ZZQ',
  coinId: 'zzq-coin-one',
  name: 'Zzq One',
  currency: 'EUR',
  amount: '3',
  holding: cryptoHolding({ asset: 'ZZQ', amount: '3', value: 30 }),
  needsCoin: false,
  places: [],
  history: { status: 'none', points: [] },
  trades: [],
  olderTrades: false,
};

const refetch = vi.fn();
const refetchTransfers = vi.fn();

function hook(overrides: Record<string, unknown>) {
  card.value = {
    detail,
    transfers: [],
    isPending: false,
    failed: false,
    transfersPending: false,
    transfersFailed: false,
    refetch,
    refetchTransfers,
    ...overrides,
  };
}

describe('the coin card drawer', () => {
  beforeEach(() => {
    refetch.mockReset();
    refetchTransfers.mockReset();
  });

  it('shows the card while its transactions still load, without the whole-card placeholder', () => {
    hook({ transfersPending: true });

    render(<CoinCardDrawer onChooseCoin={vi.fn()} />);

    expect(screen.getByText('Zzq One')).toBeInTheDocument();
    expect(screen.queryByTestId('coin-card-loading')).toBeNull();
  });

  it('says the transactions failed instead of showing none, and retries only them', () => {
    hook({ transfersFailed: true });

    render(<CoinCardDrawer onChooseCoin={vi.fn()} />);

    expect(screen.getByText(/transactions could not be loaded/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(refetchTransfers).toHaveBeenCalledTimes(1);
    expect(refetch).not.toHaveBeenCalled();
  });
});
