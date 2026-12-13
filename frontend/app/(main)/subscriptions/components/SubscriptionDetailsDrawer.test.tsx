import { fireEvent, screen, waitFor } from '@testing-library/react';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { budgetItem, subscriptionRow } from '@/app/test/fixtures/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import type { SubscriptionItem } from '../hooks/useSubscriptionsPage';
import { normalizeSubscription } from '../hooks/useSubscriptionsPage';
import { SubscriptionDetailsDrawer } from './SubscriptionDetailsDrawer';

const apiPost = vi.hoisted(() => vi.fn(async () => ({ data: {} })));

vi.mock('@/app/i18n', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/i18n')>()),
  useLocale: () => ({ locale: 'en' }),
}));

vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/lib/api', () => ({ default: { post: apiPost }, apiBaseUrl: '/api/v1' }));
vi.mock('@/app/lib/query-fn-schema', () => ({
  apiQueryDecoded: vi.fn(async ({ url }: { url: string }) =>
    url === '/budgets'
      ? [budgetItem({ id: 'budget-1', name: 'Software' })]
      : {
    subscription: {},
    charges: [
      {
        id: 'charge-1',
        transactionId: null,
        amount: '42.00',
        currency: 'ILS',
        chargeDate: '2026-09-10',
        expectedAmount: '42.00',
        expectedDate: null,
        matchStatus: 'matched',
        createdAt: '2026-09-10T00:00:00.000Z',
      },
    ],
    decisions: [],
    autoLinkPayees: [{ payeeId: 'payee-1', name: 'ACME Music Ltd', shared: false }],
  }),
}));

vi.mock('@/app/components/CustomDatePicker', () => ({
  default: ({ onChange }: { onChange: (value: string) => void }) => (
    <input aria-label="Payment date" onChange={event => onChange(event.target.value)} />
  ),
}));
vi.mock('@/app/components/ui/drawer-shell', () => ({
  DrawerShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const subscription: SubscriptionItem = normalizeSubscription(
  subscriptionRow({
    id: 'sub-1',
    vendorName: 'ACME Store - Wireless Buds',
    amount: '42.00',
    currency: 'ILS',
    nextChargeDate: '2026-11-10',
  }),
);

function renderDrawer(overrides: Partial<SubscriptionItem> = {}) {
  const onDecision = vi.fn(async () => undefined);
  const onEdit = vi.fn();
  const onStatusChange = vi.fn(async () => undefined);
  const onConfirm = vi.fn();
  const onDismiss = vi.fn();
  const onClose = vi.fn();
  const onUse = vi.fn(async () => undefined);
  const onSinkingFund = vi.fn(async () => undefined);
  renderWithQuery(
    <SubscriptionDetailsDrawer
      subscription={{ ...subscription, ...overrides }}
      onClose={onClose}
      onEdit={onEdit}
      onDecision={onDecision}
      onStatusChange={onStatusChange}
      onConfirm={onConfirm}
      onDismiss={onDismiss}
      onUse={onUse}
      onSinkingFund={onSinkingFund}
    />,
  );
  return { onDecision, onEdit, onStatusChange, onConfirm, onDismiss, onClose, onUse, onSinkingFund };
}

describe('SubscriptionDetailsDrawer', () => {
  it('shows the status as a word with a dot, the price and each date on its own line', () => {
    renderDrawer();

    expect(screen.getByText('Active')).toHaveClass('seneca-sub-detail__dot');
    expect(screen.getByText('₪42')).toBeInTheDocument();
    expect(screen.getByText('Expected charge').nextSibling).toHaveTextContent('Nov 10, 2026');
    expect(screen.getByText('Last charge').nextSibling).toHaveTextContent('—');
    expect(screen.getByText('A')).toBeInTheDocument();
  });

  it('shows nothing beyond the price and dates: no owner, review, reason or history', () => {
    renderDrawer();

    expect(screen.queryByText('Owner')).toBeNull();
    expect(screen.queryByText('Reason')).toBeNull();
    expect(screen.queryByText('Charge history')).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('cancels from a quiet text button', () => {
    const { onDecision } = renderDrawer();

    const cancel = screen.getByRole('button', { name: 'Record cancellation' });
    expect(cancel).toHaveClass('MuiButton-text');
    fireEvent.click(cancel);

    expect(onDecision).toHaveBeenCalledWith('sub-1', 'cancelled');
  });

  it('lists the payments and offers to link one typed in by hand', async () => {
    renderDrawer();

    expect(await screen.findByText('Sep 10, 2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Link' })).toBeInTheDocument();
  });

  it('names the budget the subscription is paid from', async () => {
    renderDrawer({ budgetId: 'budget-1' });

    expect((await screen.findByText('Budget')).nextSibling).toHaveTextContent('Software');
  });

  it('says which payees are added automatically', async () => {
    renderDrawer();

    expect(
      await screen.findByText('New rows from ACME Music Ltd are added here automatically.'),
    ).toBeInTheDocument();
  });

  it('records a payment typed in against the subscription', async () => {
    renderDrawer();

    fireEvent.click(screen.getByRole('button', { name: 'Add payment' }));
    fireEvent.change(screen.getByLabelText('Payment date'), { target: { value: '2026-08-10' } });
    fireEvent.change(screen.getByPlaceholderText('42'), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith('/subscriptions/sub-1/charges', {
        chargeDate: '2026-08-10',
        amount: 40,
      }),
    );
  });

  it('opens the form to correct the name or the price', () => {
    const { onEdit } = renderDrawer();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Subscription' }));

    expect(onEdit).toHaveBeenCalled();
  });

  it('offers a detected one three ways on, one of them the main one, and no cancelling', () => {
    const { onConfirm, onClose } = renderDrawer({ status: 'detected' });

    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect(confirm).toHaveClass('MuiButton-contained');
    for (const name of ['Merge with an existing subscription', 'Dismiss']) {
      expect(screen.getByRole('button', { name })).toHaveClass('MuiButton-text');
    }
    expect(screen.queryByRole('button', { name: 'Record cancellation' })).toBeNull();

    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith('sub-1');
    // It stays open and shows the new status.
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on a dismissal, before the subscription is gone', () => {
    const { onDismiss, onClose } = renderDrawer({ status: 'detected' });

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));

    expect(onDismiss).toHaveBeenCalledWith('sub-1');
    expect(onClose.mock.invocationCallOrder[0]).toBeLessThan(
      onDismiss.mock.invocationCallOrder[0],
    );
  });

  it.each(['active', 'paused', 'cancelled'] as const)(
    'offers none of them on a subscription that is %s',
    status => {
      renderDrawer({ status });

      expect(screen.queryByRole('button', { name: /Confirm|Dismiss|Merge/ })).toBeNull();
    },
  );

  it('pauses an active subscription', () => {
    const { onStatusChange } = renderDrawer();

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));

    expect(onStatusChange).toHaveBeenCalledWith('sub-1', 'paused');
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
  });

  it('resumes a paused one, which can still be cancelled', () => {
    const { onStatusChange } = renderDrawer({ status: 'paused' });

    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));

    expect(onStatusChange).toHaveBeenCalledWith('sub-1', 'active');
    expect(screen.getByRole('button', { name: 'Record cancellation' })).toBeInTheDocument();
  });

  it('brings a cancelled one back', () => {
    const { onStatusChange } = renderDrawer({ status: 'cancelled' });

    fireEvent.click(screen.getByRole('button', { name: 'Reactivate' }));

    expect(onStatusChange).toHaveBeenCalledWith('sub-1', 'active');
  });

  it('drops the cancel button once the subscription is cancelled', () => {
    renderDrawer({ status: 'cancelled' });

    expect(screen.queryByRole('button', { name: 'Record cancellation' })).toBeNull();
  });

  it('offers "Used it", the cost per use and "Set aside" on desktop too (#1368)', () => {
    const { onUse, onSinkingFund } = renderDrawer({
      frequency: 'annual',
      usageCount: 4,
      costPerUse: 6,
      monthlySetAside: 14,
    });

    expect(
      screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === '6 ILS per use (4)'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Used it' }));
    expect(onUse).toHaveBeenCalledWith('sub-1');
    fireEvent.click(screen.getByRole('button', { name: /Set aside 14 ILS ?\/month/ }));
    expect(onSinkingFund).toHaveBeenCalledWith('sub-1');
  });

  it('shows the linked savings goal instead, and nothing of it once cancelled', () => {
    renderDrawer({ monthlySetAside: 14, sinkingGoalId: 'goal-1' });
    expect(screen.getByText('Savings goal')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Set aside/ })).toBeNull();
  });

  it('offers neither action on a cancelled subscription', () => {
    renderDrawer({ status: 'cancelled', monthlySetAside: 14 });
    expect(screen.queryByRole('button', { name: 'Used it' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Set aside/ })).toBeNull();
  });
});
