// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ManualExpenseDraft } from '@/app/lib/statement-expense-drawer';
import { RecentEntryChips } from './RecentEntryChips';

const entry = vi.hoisted(() => ({
  merchant: 'ACME Store',
  amount: '12.50',
  currency: 'EUR',
  categoryId: null,
  walletId: null,
}));

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ heading: Object.assign(['Recent'], { value: 'Recent' }) }),
}));
vi.mock('./hooks/useRecentManualEntries', () => ({
  useRecentManualEntries: () => ({ entries: [entry], accounts: [] }),
}));

afterEach(cleanup);

describe('RecentEntryChips', () => {
  it('keeps the goal the form was opened for', () => {
    const onPick = vi.fn();
    render(<RecentEntryChips open categories={[]} onPick={onPick} />);

    fireEvent.click(screen.getByRole('button'));

    const fill = onPick.mock.calls[0][0] as (current: ManualExpenseDraft) => ManualExpenseDraft;
    const filled = fill({ goalId: 'goal-1' } as ManualExpenseDraft);
    expect(filled).toMatchObject({ goalId: 'goal-1', merchant: entry.merchant });
  });
});
