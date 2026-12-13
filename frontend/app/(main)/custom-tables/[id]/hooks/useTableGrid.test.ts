import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn();

vi.mock('@/app/lib/api', () => ({ default: { get: (...args: unknown[]) => get(...args) } }));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn() } }));

import { useTableGrid } from './useTableGrid';

const params = {
  tableId: 't1',
  isAuthenticated: true,
  combinedFiltersParam: undefined,
  sort: null,
  loadRowsFailedMessage: 'failed',
};

describe('useTableGrid', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue({ data: { items: [], meta: { total: 0 } } });
  });

  // Раньше loadRows зависел от заново создаваемых на каждый рендер помощников,
  // из-за чего эффект сброса дергал setRows([]) бесконечно.
  it('keeps loadRows stable across re-renders', () => {
    const { result, rerender } = renderHook(() => useTableGrid(params));
    const first = result.current.loadRows;
    rerender();
    rerender();
    expect(result.current.loadRows).toBe(first);
  });

  // #1392: the header said "0 rows" after a saved row and "2 rows" after deleting one of two.
  it('counts rows added or deleted on the page without a reload', async () => {
    const row = (n: number) => ({ id: `r${n}`, rowNumber: n, data: {}, sourceKey: null });
    get.mockResolvedValue({ data: { items: [row(1), row(2)], meta: { total: 2 } } });
    const { result } = renderHook(() => useTableGrid(params));
    await waitFor(() => expect(result.current.total).toBe(2));

    act(() => result.current.setRows(rows => rows.filter(r => r.id !== 'r1')));
    expect(result.current.total).toBe(1);

    act(() => result.current.setRows(rows => [...rows, ...[row(3), row(4)].map(r => ({ ...r }))]));
    expect(result.current.total).toBe(3);
  });

  // A draft from "Add row" is not on the server yet: not counted, and "load more" must not lose it.
  it('counts a new row once it is saved, across loading more rows', async () => {
    const row = (n: number) => ({ id: `r${n}`, rowNumber: n, data: {}, sourceKey: null });
    get.mockResolvedValueOnce({ data: { items: [row(1), row(2)], meta: { total: 3 } } });
    const { result } = renderHook(() => useTableGrid(params));
    await waitFor(() => expect(result.current.total).toBe(3));

    act(() => result.current.setRows(rows => [...rows, { ...row(9), id: 'temp-1' }]));
    expect(result.current.total).toBe(3);

    get.mockResolvedValueOnce({ data: { items: [row(3)], meta: { total: 3 } } });
    await act(async () => result.current.loadRows());
    expect(result.current.total).toBe(3);

    act(() => result.current.setRows(rows => rows.map(r => (r.id === 'temp-1' ? row(4) : r))));
    expect(result.current.total).toBe(4);
  });

  it('loads the next page after the last server row, not after a draft or a saved new row', async () => {
    const row = (n: number) => ({ id: `r${n}`, rowNumber: n, data: {}, sourceKey: null });
    const first = Array.from({ length: 50 }, (_, i) => row(i + 1));
    get.mockResolvedValueOnce({ data: { items: first, meta: { total: 120 } } });
    const { result } = renderHook(() => useTableGrid(params));
    await waitFor(() => expect(result.current.rows).toHaveLength(50));

    act(() => result.current.setRows(rows => [...rows, { ...row(51), id: 'temp-1' }]));
    get.mockResolvedValueOnce({ data: { items: [row(51)], meta: { total: 120 } } });
    await act(async () => result.current.loadRows());
    expect(get.mock.lastCall?.[1].params.cursor).toBe(50);

    // Saved, the server numbers it after every row: 121.
    act(() => result.current.setRows(rows => rows.map(r => (r.id === 'temp-1' ? row(121) : r))));
    get.mockResolvedValueOnce({ data: { items: [], meta: { total: 121 } } });
    await act(async () => result.current.loadRows());
    expect(get.mock.lastCall?.[1].params.cursor).toBe(51);
  });

  it('pages a sorted table by the saved rows it shows, not counting a draft', async () => {
    const row = (n: number) => ({ id: `r${n}`, rowNumber: n, data: {}, sourceKey: null });
    const sorted = { ...params, sort: { col: 'a', dir: 'asc' as const } };
    get.mockResolvedValueOnce({
      data: { items: Array.from({ length: 50 }, (_, i) => row(i + 1)), meta: { total: 120 } },
    });
    const { result } = renderHook(() => useTableGrid(sorted));
    await waitFor(() => expect(result.current.rows).toHaveLength(50));

    act(() => result.current.setRows(rows => [...rows, { ...row(51), id: 'temp-1' }]));
    await act(async () => result.current.loadRows());
    expect(get.mock.lastCall?.[1].params.offset).toBe(50);
  });

  it('forgets the last table\'s count when another one opens', async () => {
    get.mockResolvedValueOnce({ data: { items: [], meta: { total: 120 } } });
    const { result, rerender } = renderHook(props => useTableGrid(props), { initialProps: params });
    await waitFor(() => expect(result.current.total).toBe(120));

    get.mockImplementation(() => new Promise(() => undefined));
    rerender({ ...params, tableId: 't2' });

    expect(result.current.total).toBeNull();
  });

  it('settles instead of re-rendering forever', async () => {
    let renders = 0;
    renderHook(() => {
      renders += 1;
      return useTableGrid(params);
    });
    await new Promise(resolve => setTimeout(resolve, 400));
    expect(renders).toBeLessThan(10);
  });
});
