// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiResponse } from '@/app/test/api-response';
import { subscriptionRow } from '@/app/test/fixtures/contracts';
import { createTestQueryClient, renderWithQuery } from '@/app/test/query-wrapper';
import { normalizeSubscription } from '../hooks/useSubscriptionsPage';
import { MergeDetectedSubscription } from './MergeDetectedSubscription';

const api = vi.hoisted(() => ({ post: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const refreshed = vi.hoisted(() => vi.fn());
const rows = vi.hoisted(() => ({ current: [] as unknown[] }));

vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/lib/invalidate-document-lists', () => ({ invalidateFinancialData: refreshed }));
vi.mock('@/app/lib/query-fn-schema', () => ({
  apiQueryDecoded: async () => rows.current,
  checkContract: (_name: string, payload: unknown) => payload,
}));
vi.mock('@/app/components/ui/drawer-shell', () => ({
  DrawerShell: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) =>
    isOpen ? <div data-testid="picker">{children}</div> : null,
}));

const kept = subscriptionRow({ id: 'sub-kept', vendorName: 'Cloud plan', status: 'active' });
const detected = subscriptionRow({ id: 'sub-found', vendorName: 'ACME Cloud', status: 'detected' });
const alike = subscriptionRow({ id: 'sub-alike', vendorName: 'ACME Cloud Pro', status: 'paused' });
const old = subscriptionRow({ id: 'sub-old', vendorName: 'ACME Cloud Old', status: 'cancelled' });

async function openPicker(onMerged = vi.fn()) {
  const client = createTestQueryClient();
  renderWithQuery(
    <MergeDetectedSubscription subscription={normalizeSubscription(detected)} onMerged={onMerged} />,
    { client },
  );
  fireEvent.click(screen.getByRole('button', { name: 'Merge with an existing subscription' }));
  await screen.findByText('Cloud plan');
  return { client, onMerged };
}

describe('MergeDetectedSubscription', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rows.current = [kept, detected, alike, old];
  });

  it('lists the others, a like name first, without itself and the cancelled ones', async () => {
    await openPicker();

    const names = [...document.querySelectorAll('.seneca-merge-subscription__name')];
    expect(names.map(name => name.textContent)).toEqual(['ACME Cloud Pro', 'Cloud plan']);
    expect(screen.getByText(/The detected one leaves the list/)).toBeInTheDocument();
    expect(screen.queryByText(/payments in the form/)).toBeNull();
  });

  it('merges in one request, closes, then refreshes every figure', async () => {
    api.post.mockResolvedValue(apiResponse({ leftOut: 0 }));
    const { client, onMerged } = await openPicker();
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    fireEvent.click(screen.getByText('Cloud plan'));

    await waitFor(() => expect(refreshed).toHaveBeenCalled());
    expect(api.post.mock.calls).toEqual([['/subscriptions/sub-found/merge', { targetId: 'sub-kept' }]]);
    expect(toast.success).toHaveBeenCalledWith('Added to Cloud plan.');
    expect(onMerged.mock.invocationCallOrder[0]).toBeLessThan(refreshed.mock.invocationCallOrder[0]);
    expect(screen.queryByTestId('picker')).toBeNull();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['subscriptions', 'ws-1'] });
  });

  it('says how many payments are left to link by hand', async () => {
    api.post.mockResolvedValue(apiResponse({ leftOut: 2 }));
    await openPicker();

    fireEvent.click(screen.getByText('Cloud plan'));

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Added to Cloud plan. Payments to link by hand: 2.',
      ),
    );
  });

  it('stays open when the merge is refused', async () => {
    api.post.mockRejectedValue(new Error('offline'));
    const { onMerged } = await openPicker();

    fireEvent.click(screen.getByText('Cloud plan'));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(onMerged).not.toHaveBeenCalled();
    expect(screen.getByTestId('picker')).toBeInTheDocument();
  });
});
