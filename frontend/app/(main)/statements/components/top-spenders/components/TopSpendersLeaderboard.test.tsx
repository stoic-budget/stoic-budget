import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TopSpenderAggregateRow } from '../top-spenders.types';
import { TopSpendersLeaderboard } from './TopSpendersLeaderboard';

vi.mock('@/app/components/ui/EmptyStateIllustration', () => ({ EmptyStateIllustration: () => null }));
vi.mock('@/app/lib/user-format-store', () => ({
  formatStoredDate: (value: string) => value,
  readStoredFormatPreferences: () => ({}),
}));

const row: TopSpenderAggregateRow = {
  id: 'r1',
  company: 'Rewe',
  sourceType: 'receipt',
  sourceChannel: 'receipt',
  flowType: 'spend',
  count: 4,
  total: 100,
  average: 25,
  lastDate: '2026-09-01',
  currency: 'EUR',
} as TopSpenderAggregateRow;

const renderWith = (sortKey: 'amount' | 'average' | 'operations', rows = [row]) =>
  render(
    <TopSpendersLeaderboard
      rows={rows}
      sortKey={sortKey}
      onSortChange={() => {}}
      onRowClick={() => {}}
      title="List"
      currency="EUR"
      sourceLabels={{ sourceBank: 'Bank', sourceReceipt: 'Receipt', sourceCrypto: 'Crypto', sourceManual: 'Manual' }}
      sortLabels={{ sortByAmount: 'By amount', sortByAverage: 'By average', sortByOperations: 'By operations' }}
      columnLabels={{
        company: 'Company',
        manualRows: 'Entered by hand',
        source: 'Source',
        operations: 'Operations',
        average: 'Average',
        amount: 'Amount',
        lastOperation: 'Last',
      }}
      emptyLabel="Empty"
    />,
  );

describe('TopSpendersLeaderboard', () => {
  it('heads the rows typed in by hand with the reader\'s wording, not an empty cell', () => {
    renderWith('amount', [{ ...row, id: 'manual', company: '' }]);

    expect(screen.getByRole('button', { name: 'Entered by hand' })).toBeTruthy();
  });

  it('marks the sorted column, not always the amount', () => {
    renderWith('average');

    const average = screen.getByRole('columnheader', { name: /Average/ });
    expect(average.getAttribute('aria-sort')).toBe('descending');
    expect(screen.getByRole('columnheader', { name: /Amount/ }).getAttribute('aria-sort')).toBeNull();
    expect(screen.getByRole('tab', { name: 'By average' }).getAttribute('aria-selected')).toBe('true');
    // The sorted column carries the weight (500 since the quiet pass), the others do not.
    expect(screen.getByText(/^€25$/).style.fontWeight).toBe('500');
    expect(screen.getByText(/^€100$/).style.fontWeight).toBe('');
  });
});
