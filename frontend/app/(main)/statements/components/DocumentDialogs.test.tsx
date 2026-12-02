// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DocumentDialogs } from './DocumentDialogs';
import type { StatementLike } from './StatementsListView.utils';

/** Every text reads as its key, at any depth (ConfirmModal reads nested ones). */
const textNode = (key: string): unknown =>
  new Proxy(
    {},
    {
      get: (_target, prop) =>
        prop === 'value' ? `${key} ({count})` : typeof prop === 'string' ? textNode(prop) : undefined,
    },
  );
vi.mock('@/app/i18n', () => ({ useIntlayer: () => textNode('root') }));

const view = (copies: number) => ({
  mergePlan: null,
  mergeRunning: false,
  confirmMergeSelectedDuplicates: vi.fn(),
  cancelMergeSelectedDuplicates: vi.fn(),
  deletePlan: {
    items: [{ id: 'january' }, { id: 'receipt-scan' }] as StatementLike[],
    booked: 1,
    older: 0,
    copies,
  },
  deleteRunning: false,
  confirmDeleteSelected: vi.fn(),
  cancelDeleteSelected: vi.fn(),
});

describe('DocumentDialogs: the delete question', () => {
  it('says what happens to the expenses and to the copies elsewhere in one dialog', () => {
    render(<DocumentDialogs v={view(2) as never} mergeLabel="Merge" />);

    expect(screen.getByText('deleteExpensesGo (1)')).toBeTruthy();
    expect(screen.getByText('confirmDeleteCopies (2)')).toBeTruthy();
  });

  it('leaves the copies line out when nothing copies the selection', () => {
    render(<DocumentDialogs v={view(0) as never} mergeLabel="Merge" />);

    expect(screen.queryByText(/confirmDeleteCopies/)).toBeNull();
  });
});
