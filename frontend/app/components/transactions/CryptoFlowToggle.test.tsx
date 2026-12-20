// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiResponse } from '@/app/test/api-response';
import { transactionItem } from '@/app/test/fixtures/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { CryptoFlowToggle } from './CryptoFlowToggle';
import type { Transaction } from './types';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/lib/invalidate-document-lists', () => ({ invalidateFinancialData: vi.fn() }));
vi.mock('react-hot-toast', () => {
  const toastFn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: toastFn };
});

const ID = 'crypto-row';

/** `GET /transactions/:id` of the row, and what a bulk update answers for it. */
const record = (fields: Record<string, unknown> = {}) => ({
  ...transactionItem({ id: ID, cryptoWalletId: 'wallet-1' }),
  payeeId: null,
  payee: null,
  categorySource: null,
  splitGroupId: null,
  splitIndex: null,
  isDuplicate: false,
  ...fields,
});

function row(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: ID,
    transactionDate: '2026-11-03',
    counterpartyName: '0x1111…2222',
    paymentPurpose: 'USDT sent',
    debit: 40,
    credit: 0,
    amount: -40,
    transactionType: 'expense',
    cryptoWalletId: 'wallet-1',
    countsAsFlow: false,
    ...overrides,
  };
}

const tick = () => screen.getByRole('checkbox', { name: 'Count in income and spending' });

describe('CryptoFlowToggle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockResolvedValue(apiResponse(record({ settlesBill: false })));
    api.post.mockResolvedValue(apiResponse([record({ countsAsFlow: true })]));
  });

  it('counts a crypto payment as spending from its tick', async () => {
    renderWithQuery(<CryptoFlowToggle transaction={row()} />);
    expect(tick()).not.toBeChecked();
    expect(
      screen.getByText('Swaps and moves between your own wallets do not count.'),
    ).toBeInTheDocument();

    fireEvent.click(tick());

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/transactions/bulk-update', {
        items: [{ id: ID, updates: { countsAsFlow: true } }],
      }),
    );
  });

  it('shows a bill-paying row left out of budgets as not counted, and lets the tick bring it back', async () => {
    api.get.mockResolvedValue(
      apiResponse(record({ settlesBill: true, excludedFromBudgets: true, countsAsFlow: true })),
    );
    renderWithQuery(
      <CryptoFlowToggle transaction={row({ excludedFromBudgets: true, countsAsFlow: true })} />,
    );

    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByText('Counted because it pays a bill')).not.toBeInTheDocument();
    expect(tick()).not.toBeChecked();
    expect(tick()).toBeEnabled();

    fireEvent.click(tick());

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/transactions/bulk-update', {
        items: [{ id: ID, updates: { countsAsFlow: true } }],
      }),
    );
  });

  it('shows a row that pays a bill counted, and why it cannot be unticked', async () => {
    api.get.mockResolvedValue(apiResponse(record({ settlesBill: true })));
    renderWithQuery(<CryptoFlowToggle transaction={row()} />);

    expect(await screen.findByText('Counted because it pays a bill')).toBeInTheDocument();
    expect(tick()).toBeChecked();
    expect(tick()).toBeDisabled();
  });

  it('cannot count a transfer leg, and says so', () => {
    renderWithQuery(<CryptoFlowToggle transaction={row({ transferPairId: 'pair-1' })} />);

    expect(tick()).toBeDisabled();
    expect(
      screen.getByText('Not counted: a move between your own accounts'),
    ).toBeInTheDocument();
  });

  it('cannot count a row with no price for its day, and says so', () => {
    renderWithQuery(<CryptoFlowToggle transaction={row({ debit: 0, credit: 0, amount: 0 })} />);

    expect(tick()).toBeDisabled();
    expect(screen.getByText('Not counted: no price for this day yet')).toBeInTheDocument();
  });
});
