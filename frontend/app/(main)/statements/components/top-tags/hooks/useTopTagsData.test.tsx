// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTopTagsData } from './useTopTagsData';

const board = vi.hoisted(() => ({
  table: { data: undefined as unknown, isPending: false, isError: false },
  asked: [] as unknown[][],
}));

vi.mock('@/app/(main)/statements/hooks/useTopLeaderboard', () => ({
  useTopLeaderboard: (...args: unknown[]) => {
    board.asked.push(args);
    return board.table;
  },
}));

const march = new Date(2026, 2, 1);
const state = { activeFlowType: 'spend', sortKey: 'total', selectedRowId: null } as never;
const tagRow = {
  id: 'bank:team trip',
  label: 'Team Trip',
  color: null,
  icon: null,
  sourceChannel: 'bank',
  count: 2,
  total: 40,
  average: 20,
  lastDate: '2026-03-04',
};
const run = () =>
  renderHook(() =>
    useTopTagsData({ currentWorkspace: { id: 'ws-1', name: 'Main workspace' }, month: march, state }),
  ).result.current;

describe('useTopTagsData', () => {
  beforeEach(() => {
    board.asked = [];
    board.table = { data: undefined, isPending: false, isError: false };
  });

  it('asks the server for the tags table and reads each row as a named row, adding nothing', () => {
    board.table.data = {
      currency: 'EUR',
      count: 2,
      missing: [],
      totals: { total: 40, statementTotal: 40, receiptTotal: 0, operations: 1 },
      comparison: null,
      rows: [tagRow],
      records: [],
    };
    const data = run();
    expect(board.asked[0]).toEqual(['tag', 'expense', march]);
    expect(data.sortedAggregatedRows[0]).toMatchObject({ category: 'Team Trip', total: 40 });
    // The total is the server's: one row counted once, not the sum of its tag rows.
    expect(data.totals?.total).toBe(40);
    expect(data.isEmpty).toBe(false);
  });

  it('passes a failed load and the currencies with no rate on, with no total', () => {
    board.table = { data: undefined, isPending: false, isError: true };
    expect(run().failed).toBe(true);
    board.table = {
      data: { count: 1, missing: [{ currency: 'ZZM', firstDay: '2026-03-16' }], totals: null, rows: [], records: [] },
      isPending: false,
      isError: false,
    };
    const data = run();
    expect(data.unrated).toEqual(['ZZM']);
    expect(data.totals).toBeNull();
    expect(data.isEmpty).toBe(false);
  });
});
