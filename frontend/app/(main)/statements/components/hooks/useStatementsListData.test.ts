// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_STATEMENT_FILTERS } from '../filters/statement-filters';
import { useStatementsListData } from './useStatementsListData';

const noData = { data: undefined, isPending: true, isFetching: true, isError: false, refetch: vi.fn() };
const receiptsQuery = vi.hoisted(() => vi.fn());

vi.mock('react-hot-toast', () => ({ default: { error: vi.fn() } }));
vi.mock('./useStatementsQuery', () => ({ useStatementsQuery: () => noData }));
vi.mock('./useReceiptDocumentsQuery', () => ({
  useReceiptDocumentsQuery: (params: unknown) => {
    receiptsQuery(params);
    return noData;
  },
}));
vi.mock('./useAutoOpenParsedStatement', () => ({ useAutoOpenParsedStatement: vi.fn() }));

const params = {
  appliedFilters: DEFAULT_STATEMENT_FILTERS,
  search: '',
  user: { id: 'u1' },
  router: { replace: vi.fn() } as never,
  loadListErrorLabel: 'Failed to load statements',
  refreshFailedLabel: 'Failed to refresh statements',
};

describe('useStatementsListData', () => {
  it('asks for receipts by the chart link’s payee and period too', () => {
    const rowsFilter = { merchant: 'acme store', transactionsFrom: '2026-11-01' };

    renderHook(() => useStatementsListData({ ...params, rowsFilter }));

    expect(receiptsQuery).toHaveBeenLastCalledWith(expect.objectContaining({ rowsFilter }));
  });

  // Regression: `data ?? []` minted a new empty array per render while the
  // queries had no data, which re-ran every memo and effect downstream and put
  // /statements/submit into an infinite render loop.
  it('returns the same empty arrays across renders while the queries have no data', () => {
    const { result, rerender } = renderHook(() => useStatementsListData(params));
    const first = result.current;

    rerender();

    expect(result.current.statements).toBe(first.statements);
    expect(result.current.receipts).toBe(first.receipts);
  });
});
