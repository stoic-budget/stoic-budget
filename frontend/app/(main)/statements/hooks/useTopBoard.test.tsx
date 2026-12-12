// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TopLeaderboard } from '@/app/lib/contracts';
import { type TopBoardRow, useTopBoard } from './useTopBoard';

const leaderboard = vi.hoisted(() => vi.fn());
vi.mock('@/app/(main)/statements/hooks/useTopLeaderboard', () => ({
  useTopLeaderboard: leaderboard,
}));

const answer = (over: Partial<TopLeaderboard> = {}): TopLeaderboard => ({
  currency: 'EUR',
  type: 'expense',
  groupBy: 'payee',
  dateFrom: '2026-03-01',
  dateTo: '2026-03-31',
  count: 3,
  missing: [],
  totals: { total: 30, statementTotal: 30, receiptTotal: 0, operations: 3 },
  comparison: null,
  rows: [
    {
      id: 'bank:acme store',
      label: 'ACME Store',
      color: null,
      icon: null,
      sourceChannel: 'bank',
      count: 2,
      total: 20,
      average: 10,
      lastDate: '2026-03-10',
    },
    {
      id: 'bank:example bakery',
      label: 'Example Bakery',
      color: null,
      icon: null,
      sourceChannel: 'bank',
      count: 1,
      total: 10,
      average: 10,
      lastDate: '2026-03-12',
    },
  ],
  records: [],
  ...over,
});

const toRow = (row: TopBoardRow) => ({ ...row, merchant: row.label });
const params = {
  groupBy: 'payee' as const,
  flowType: 'spend' as const,
  sortKey: 'amount' as const,
  selectedRowId: null,
  month: new Date(2026, 2, 1),
  workspaceName: 'Home',
};
const serve = (data: TopLeaderboard | undefined, drill?: Partial<TopLeaderboard>) =>
  leaderboard.mockImplementation((_g, _t, _m, rowId?: string | null) => ({
    data: rowId ? { ...data, ...drill } : data,
    isPending: data === undefined,
  }));

describe('useTopBoard', () => {
  it('shows the server rows as they came, largest first, with the server totals', () => {
    serve(answer());
    const { result } = renderHook(() => useTopBoard(params, toRow));
    expect(result.current.sortedAggregatedRows.map(row => row.merchant)).toEqual([
      'ACME Store',
      'Example Bakery',
    ]);
    expect(result.current.sortedAggregatedRows[0]).toMatchObject({
      sourceType: 'statement',
      flowType: 'spend',
      currency: 'EUR',
    });
    expect(result.current.totals).toEqual({
      total: 30,
      statementTotal: 30,
      receiptTotal: 0,
      operations: 3,
    });
    expect(result.current.unrated).toEqual([]);
    expect(leaderboard).toHaveBeenCalledWith('payee', 'expense', params.month);
  });

  it('sorts by the column picked, without asking the server again', () => {
    serve(answer());
    const { result } = renderHook(() => useTopBoard({ ...params, sortKey: 'operations' }, toRow));
    expect(result.current.sortedAggregatedRows.map(row => row.count)).toEqual([2, 1]);
  });

  it('asks for income when the flow is income', () => {
    serve(answer());
    renderHook(() => useTopBoard({ ...params, flowType: 'income' }, toRow));
    expect(leaderboard).toHaveBeenCalledWith('payee', 'income', params.month);
  });

  it('names the currencies without a rate, shows no total and no rows, and is not empty', () => {
    serve(
      answer({
        count: 1,
        totals: null,
        rows: [],
        missing: [{ currency: 'ZZM', firstDay: '2026-03-16' }],
      }),
    );
    const { result } = renderHook(() => useTopBoard(params, toRow));
    expect(result.current.unrated).toEqual(['ZZM']);
    expect(result.current.missing).toEqual([{ currency: 'ZZM', firstDay: '2026-03-16' }]);
    expect(result.current.totals).toBeNull();
    expect(result.current.sortedAggregatedRows).toEqual([]);
    expect(result.current.isEmpty).toBe(false);
  });

  it('is empty only when the server counted no rows', () => {
    serve(answer({ count: 0, rows: [] }));
    const { result } = renderHook(() => useTopBoard(params, toRow));
    expect(result.current.isEmpty).toBe(true);
  });

  it('reads the operations behind a picked row from the server, in the currency they were booked in', () => {
    serve(answer(), {
      records: [
        { id: 'tx-1', date: '2026-03-10', sourceChannel: 'bank', amount: -4.5, currency: 'KWD' },
      ],
    });
    const { result } = renderHook(() =>
      useTopBoard({ ...params, selectedRowId: 'bank:acme store' }, toRow),
    );
    expect(leaderboard).toHaveBeenCalledWith('payee', 'expense', params.month, 'bank:acme store');
    expect(result.current.selectedRow?.merchant).toBe('ACME Store');
    expect(result.current.drillDownRecords).toEqual([
      {
        id: 'tx-1',
        dateValue: '2026-03-10',
        sourceChannel: 'bank',
        workspaceName: 'Home',
        amount: -4.5,
        currencyValue: 'KWD',
      },
    ]);
  });

  it('asks for no operations while no row is picked', () => {
    serve(answer());
    renderHook(() => useTopBoard(params, toRow));
    expect(leaderboard).toHaveBeenCalledWith('payee', 'expense', params.month, null);
  });

  it('says the operations of a picked row are still loading, and not before a row is picked', () => {
    leaderboard.mockImplementation((_g, _t, _m, rowId?: string | null) =>
      rowId ? { data: undefined, isPending: true } : { data: answer(), isPending: false },
    );
    const picked = renderHook(() =>
      useTopBoard({ ...params, selectedRowId: 'bank:acme store' }, toRow),
    );
    const none = renderHook(() => useTopBoard(params, toRow));

    expect(picked.result.current.drillLoading).toBe(true);
    expect(picked.result.current.drillDownRecords).toEqual([]);
    expect(none.result.current.drillLoading).toBe(false);
  });
});
