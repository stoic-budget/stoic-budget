import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReceiptRecord } from '@/app/lib/api';
import { useReceiptMatchCandidates } from './useReceiptMatchCandidates';

const api = vi.hoisted(() => ({ transactionMatches: vi.fn() }));
vi.mock('@/app/lib/api', () => ({ receiptsApi: { transactionMatches: api.transactionMatches } }));

const STORED_ROW = 'stored-row';
const SHOWN_ROW = 'shown-row';
const row = (id: string) => ({
  id,
  transactionDate: '2026-11-22',
  counterpartyName: 'ACME Store London',
  amount: 30,
  currency: 'GBP',
  score: 1,
  daysApart: 0,
});
/** A receipt waiting for approval whose stored suggestion names a row the screen may never show. */
const waiting = {
  id: 'receipt-1',
  status: 'draft',
  transactionId: null,
  parsedData: { amount: 30, currency: 'GBP', date: '2026-11-22' },
  metadata: { transactionMatch: { kind: 'single', transactionIds: [STORED_ROW], score: 1 } },
} as unknown as ReceiptRecord;

describe("the header's approve (#1795)", () => {
  beforeEach(() => vi.clearAllMocks());

  it('books a new transaction while the rows are offered, never the stored suggestion', async () => {
    api.transactionMatches.mockResolvedValue({ suggestion: null, data: [row(SHOWN_ROW)] });
    const { result } = renderHook(() => useReceiptMatchCandidates(waiting));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.match).toBeNull();
    expect(result.current.approveBody).toEqual({ transactionId: null });
  });

  it('books a new transaction when the suggestion its answer names is not among the rows', async () => {
    const suggestion = { kind: 'single', transactionIds: [STORED_ROW], score: 1 };
    api.transactionMatches.mockResolvedValue({ suggestion, data: [row(SHOWN_ROW)] });
    const { result } = renderHook(() => useReceiptMatchCandidates(waiting));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.approveBody).toEqual({ transactionId: null });
  });

  it('attaches to the row the match box shows', async () => {
    const suggestion = { kind: 'single', transactionIds: [SHOWN_ROW], score: 1 };
    api.transactionMatches.mockResolvedValue({ suggestion, data: [row(SHOWN_ROW)] });
    const { result } = renderHook(() => useReceiptMatchCandidates(waiting));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.approveBody).toEqual({ transactionId: SHOWN_ROW });
  });

  it("never books new for a member whose suggestion names a row they may not read", async () => {
    // That row may count the purchase already; the server refuses `{}` by name instead.
    api.transactionMatches.mockResolvedValue({
      suggestion: null,
      suggestionUnavailable: true,
      data: [row(SHOWN_ROW)],
    });
    const { result } = renderHook(() => useReceiptMatchCandidates(waiting));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.unavailable).toBe(true);
    expect(result.current.approveBody).toEqual({});
  });

  it('leaves the choice to the server before the first answer', () => {
    api.transactionMatches.mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => useReceiptMatchCandidates(waiting));
    expect(result.current.approveBody).toEqual({});
  });

  it('asks nothing for an approved receipt, nor before the receipt has loaded', () => {
    const approved = { ...waiting, status: 'approved', transactionId: SHOWN_ROW } as ReceiptRecord;
    renderHook(() => useReceiptMatchCandidates(approved));
    renderHook(() => useReceiptMatchCandidates(null));
    expect(api.transactionMatches).not.toHaveBeenCalled();
  });
});
