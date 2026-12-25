// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useReceiptDocumentsQuery } from './useReceiptDocumentsQuery';

const api = vi.hoisted(() => ({ listReceipts: vi.fn() }));
vi.mock('@/app/lib/api', () => ({ receiptDocumentsApi: api }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));

const receipt = (index: number) => ({
  id: `r-${index}`,
  status: 'draft',
  parsedData: { amount: 10 + index, currency: 'EUR', vendor: `ACME Store ${index}` },
});

describe('useReceiptDocumentsQuery', () => {
  it('reads every receipt, not one page, and each only once', async () => {
    const all = Array.from({ length: 250 }, (_, index) => receipt(index));
    api.listReceipts.mockImplementation(async ({ offset }: { offset: number }) => ({
      // The first receipt of each next page repeats the last one: a row arrived meanwhile.
      data: { receipts: all.slice(Math.max(0, offset - 1), offset + 100), total: all.length },
    }));
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useReceiptDocumentsQuery({ enabled: true }), { wrapper });

    await waitFor(() => expect(result.current.data).toHaveLength(250));
    const pages = api.listReceipts.mock.calls
      .map(([params]) => params)
      .filter(params => params.limit === 100);
    expect(pages.map(params => params.offset)).toEqual([0, 100, 200]);
  });

  it('asks for the chart link’s payee and period, as the statements are asked', async () => {
    api.listReceipts.mockReset();
    api.listReceipts.mockResolvedValue({ data: { receipts: [], total: 0 } });
    const rowsFilter = {
      merchant: 'acme store',
      transactionsFrom: '2026-11-01',
      transactionsTo: '2026-11-30',
    };

    renderHook(() => useReceiptDocumentsQuery({ rowsFilter, enabled: true }), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
      ),
    });

    await waitFor(() => expect(api.listReceipts).toHaveBeenCalled());
    for (const [params] of api.listReceipts.mock.calls) {
      expect(params).toMatchObject(rowsFilter);
    }
  });

  it('reads them all again only when one arrived', async () => {
    vi.useFakeTimers();
    const all = Array.from({ length: 250 }, (_, index) => receipt(index));
    api.listReceipts.mockReset();
    api.listReceipts.mockImplementation(
      async ({ offset, limit }: { offset: number; limit: number }) => ({
        data: { receipts: all.slice(offset, offset + limit), total: all.length },
      }),
    );
    const client = new QueryClient();
    // `data` is read while rendering, as the list does, so a new answer renders again.
    const read = () => ({ data: useReceiptDocumentsQuery({ enabled: true }).data });
    const { result } = renderHook(read, {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    const wholeReads = () =>
      api.listReceipts.mock.calls.filter(([params]) => params.limit === 100).length;
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(wholeReads()).toBe(3);

    // Two quiet minutes: one small request each time, nothing read again.
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    expect(wholeReads()).toBe(3);

    // The bot adds one, the newest.
    all.unshift(receipt(999));
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(wholeReads()).toBe(6);
    expect(result.current.data).toHaveLength(251);
  });
});
