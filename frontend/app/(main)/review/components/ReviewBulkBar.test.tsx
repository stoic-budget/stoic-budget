// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewTransactionItem } from '@/app/lib/contracts';
import type { UseReviewInboxResult } from '../hooks/useReviewInbox';
import { ReviewBulkBar } from './ReviewBulkBar';

const PAYEE = 'ACME Store';
const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  canEdit: { value: true },
}));

vi.mock('@/app/components/rules/useRules', () => ({
  useSaveRule: () => ({ mutateAsync: mocks.save, isPending: false }),
}));
vi.mock('@/app/hooks/useWorkspacePermission', () => ({
  useWorkspacePermission: () => mocks.canEdit.value,
}));
vi.mock('@/app/components/categories/CategoryPickerField', () => ({
  CategoryPickerField: () => null,
}));
// Every dictionary entry renders as its own key plus the values it is filled with.
vi.mock('@/app/i18n', () => ({
  useIntlayer: () =>
    new Proxy({}, { get: (_, key: string) => ({ value: `${key} {{payee}} {{category}}` }) }),
}));

const row = (id: string, overrides: Partial<ReviewTransactionItem> = {}): ReviewTransactionItem => ({
  kind: 'transaction',
  id,
  date: '2026-10-09',
  counterpartyName: PAYEE,
  paymentPurpose: '',
  payee: null,
  amount: 40,
  currency: 'EUR',
  transactionType: 'expense',
  categoryId: null,
  categoryName: null,
  categorySource: null,
  categoryReason: null,
  statementId: null,
  receiptId: null,
  document: null,
  ...overrides,
});

const keyRef = { current: null as (() => void) | null };
const approve = vi.fn().mockResolvedValue(undefined);
const items = [row('tx-1'), row('tx-2'), row('tx-3')];

const bar = (selected: string[], categoryId = 'cat-1', rows = items) => {
  const state = {
    items: rows,
    categories: [{ id: 'cat-1', name: 'Groceries' }],
    selected: new Set(selected),
    cursor: -1,
    busy: false,
    approve,
  } as unknown as UseReviewInboxResult;
  return (
    <ReviewBulkBar
      state={state}
      orderedItems={rows}
      categoryId={categoryId}
      setCategoryId={vi.fn()}
      categorySelectRef={{ current: null }}
      approveKeyRef={keyRef}
    />
  );
};

describe('ReviewBulkBar always file', () => {
  beforeEach(() => {
    mocks.save.mockReset().mockResolvedValue({});
    approve.mockClear();
    mocks.canEdit.value = true;
  });

  it('saves a payee → category rule when ticked, then approves', async () => {
    render(bar(['tx-1']));
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /approveWithCategory/ }));

    await waitFor(() => expect(approve).toHaveBeenCalledWith('cat-1', ['tx-1']));
    expect(mocks.save).toHaveBeenCalledWith({
      id: null,
      body: expect.objectContaining({
        conditions: [
          { field: 'counterparty_name', operator: 'contains', value: PAYEE },
          { field: 'direction', operator: 'equals', value: 'expense' },
        ],
        result: { categoryId: 'cat-1' },
      }),
    });
  });

  it('hands the a key the rule-saving approve only while the box is ticked', async () => {
    render(bar(['tx-1']));
    expect(keyRef.current).toBeNull();

    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(keyRef.current).not.toBeNull());
    keyRef.current?.();
    await waitFor(() => expect(mocks.save).toHaveBeenCalled());
  });

  it('does not carry a tick over to another payee', () => {
    const { rerender } = render(bar(['tx-1']));
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByRole('checkbox')).toBeChecked();

    const other = [row('tx-9', { counterpartyName: 'Other Shop' })];
    rerender(bar(['tx-9'], 'cat-1', other));
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });

  it('saves no rule when the box is left unticked', async () => {
    render(bar(['tx-1']));
    fireEvent.click(screen.getByRole('button', { name: /approveWithCategory/ }));

    await waitFor(() => expect(approve).toHaveBeenCalled());
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('does not approve when the rule cannot be saved', async () => {
    mocks.save.mockRejectedValue(new Error('boom'));
    render(bar(['tx-1']));
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /approveWithCategory/ }));

    await waitFor(() => expect(mocks.save).toHaveBeenCalled());
    expect(approve).not.toHaveBeenCalled();
  });

  it('shows no checkbox for several payees or without the right to edit rules', () => {
    const mixed = [row('tx-1'), row('tx-2', { counterpartyName: 'Other Shop' })];
    const { unmount } = render(bar(['tx-1', 'tx-2'], 'cat-1', mixed));
    expect(screen.queryByRole('checkbox')).toBeNull();
    unmount();

    mocks.canEdit.value = false;
    render(bar(['tx-1']));
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
