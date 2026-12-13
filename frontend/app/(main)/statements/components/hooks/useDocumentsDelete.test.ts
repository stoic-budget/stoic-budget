// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StatementLike } from '../StatementsListView.utils';
import { useDocumentsDelete } from './useDocumentsDelete';

const copiesElsewhere = vi.fn();
vi.mock('@/app/lib/statement-copies-api', () => ({
  copiesElsewhere: (...args: unknown[]) => copiesElsewhere(...args),
}));
vi.mock('@/app/lib/api', () => ({ default: {} }));
const invalidateFinancialData = vi.fn();
vi.mock('@/app/lib/invalidate-document-lists', () => ({
  invalidateFinancialData: () => invalidateFinancialData(),
}));
vi.mock('./document-delete', async importOriginal => ({
  ...(await importOriginal<typeof import('./document-delete')>()),
  deleteDocument: vi.fn(async () => undefined),
}));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => new Proxy({}, { get: (_target, key) => ({ value: String(key) }) }),
}));

const statement = (id: string, fields: Partial<StatementLike> = {}): StatementLike =>
  ({ id, status: 'completed', ...fields }) as StatementLike;

function open(items: StatementLike[]) {
  return renderHook(() =>
    useDocumentsDelete({
      displayStatements: items,
      selectedStatementIds: items.map(item => item.id),
      setSelectedStatementIds: vi.fn(),
      setSelectedActionsOpen: vi.fn(),
      search: '',
      onRefreshStatements: vi.fn(),
      onRefreshReceipts: vi.fn(),
    }),
  );
}

describe('useDocumentsDelete: rows elsewhere that copy the selection', () => {
  beforeEach(() => copiesElsewhere.mockReset());

  it('puts the count of copies outside the selection in the delete dialog', async () => {
    copiesElsewhere.mockResolvedValue(3);
    const { result } = open([
      statement('january'),
      statement('receipt-scan', { source: 'scan', expenseOnDelete: 'deleted' }),
      statement('february'),
    ]);

    await act(() => result.current.handleDeleteSelected());

    // A scan's id is its receipt's: only the statements are asked about.
    expect(copiesElsewhere).toHaveBeenCalledWith(['january', 'february']);
    expect(result.current.deletePlan).toMatchObject({ copies: 3, booked: 1, older: 0 });
  });

  it('asks nothing when only scans are selected', async () => {
    const { result } = open([statement('receipt-scan', { source: 'scan' })]);

    await act(() => result.current.handleDeleteSelected());

    expect(copiesElsewhere).not.toHaveBeenCalled();
    expect(result.current.deletePlan).toMatchObject({ copies: 0 });
  });
});

describe('useDocumentsDelete: after the delete', () => {
  // #1380: the dashboard, accounts and payees kept the trashed money for ~30 s.
  it('refreshes every figure, not only the document lists', async () => {
    copiesElsewhere.mockResolvedValue(0);
    const { result } = open([statement('january')]);

    await act(() => result.current.handleDeleteSelected());
    await act(() => result.current.confirmDeleteSelected(false));

    expect(invalidateFinancialData).toHaveBeenCalled();
  });
});
