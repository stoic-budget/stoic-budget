// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';
import type { SubscriptionFormData } from '../hooks/useSubscriptionsPage';

vi.mock('@/app/(main)/budgets/hooks/useBudgetsPage', () => ({ fetchBudgets: async () => [] }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('./SubscriptionPayments', () => ({ SubscriptionPayments: () => null }));
vi.mock('./MergeIntoSubscription', () => ({ MergeIntoSubscription: () => null }));

import { SubscriptionFormDrawer } from './SubscriptionFormDrawer';

const draft = (amount: number): SubscriptionFormData => ({
  vendorName: 'ACME Cloud',
  amount,
  frequency: 'monthly',
  currency: 'EUR',
  categoryId: '',
  budgetId: '',
  nextChargeDate: '',
  vendorDomain: '',
  payments: [],
});

const open = (amount: number) =>
  renderWithQuery(
    <SubscriptionFormDrawer
      open
      formData={draft(amount)}
      setFormData={() => undefined}
      saving={false}
      isEditing={false}
      onSave={() => undefined}
      onClose={() => undefined}
    />,
  );

describe('SubscriptionFormDrawer amount', () => {
  it('says what is wrong with a negative amount and does not save it', () => {
    open(-10);

    expect(screen.getByText('Amount must be a positive number')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('saves a positive one', () => {
    open(10);

    expect(screen.queryByText('Amount must be a positive number')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });
});
