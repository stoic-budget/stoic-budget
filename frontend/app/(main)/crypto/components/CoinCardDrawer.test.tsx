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

  it('says only the newest are shown when the list came back full, and nothing when it did not', () => {
    hook({ transfersCutAt: 100 });
    const { unmount } = render(<CoinCardDrawer onChooseCoin={vi.fn()} />);
    expect(screen.getByTestId('coin-transfers-cut')).toHaveTextContent(
      'Showing the newest 100 transactions.',
    );
    unmount();

    hook({ transfersCutAt: null });
    render(<CoinCardDrawer onChooseCoin={vi.fn()} />);
    expect(screen.queryByTestId('coin-transfers-cut')).toBeNull();
  });

  it('names both causes when a rate is missing and CoinGecko did not answer', () => {
    hook({
      detail: {
        ...detail,
        history: {
          status: 'unavailable',
          points: [
            { date: '2026-06-01', price: null },
            { date: '2026-06-02', price: null },
            { date: '2026-06-03', price: 12 },
            { date: '2026-06-04', price: 13 },
          ],
        },
        missingRates: ['USD'],
        missing: [{ currency: 'USD', firstDay: '2026-06-01' }],
      },
    });

    render(<CoinCardDrawer onChooseCoin={vi.fn()} />);

    expect(screen.getByRole('status')).toHaveTextContent(/USD/);
    expect(screen.getByTestId('coin-days-missing')).toHaveTextContent(/CoinGecko did not answer/);
  });
});
