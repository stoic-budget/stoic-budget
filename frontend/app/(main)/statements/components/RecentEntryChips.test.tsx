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

const ui = vi.hoisted(() => ({ locale: 'en' }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ heading: Object.assign(['Recent'], { value: 'Recent' }) }),
  useLocale: () => ({ locale: ui.locale }),
}));
vi.mock('./hooks/useRecentManualEntries', () => ({
  useRecentManualEntries: () => ({ entries: [entry], accounts: [] }),
}));

afterEach(() => {
  cleanup();
  ui.locale = 'en';
});

describe('RecentEntryChips', () => {
  it('keeps the goal the form was opened for', () => {
    const onPick = vi.fn();
    render(<RecentEntryChips open categories={[]} onPick={onPick} />);

    fireEvent.click(screen.getByRole('button'));

    const fill = onPick.mock.calls[0][0] as (current: ManualExpenseDraft) => ManualExpenseDraft;
    const filled = fill({ goalId: 'goal-1' } as ManualExpenseDraft);
    expect(filled).toMatchObject({ goalId: 'goal-1', merchant: entry.merchant });
  });

  it('writes the amount in the app language: German puts the euro after it (#1744)', () => {
    ui.locale = 'de';
    render(<RecentEntryChips open categories={[]} onPick={vi.fn()} />);

    expect(screen.getByRole('button').textContent).toBe('ACME Store · 12,50\u00a0€');
  });
});
