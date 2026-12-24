import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createTestQueryClient, renderHookWithQuery } from '@/app/test/query-wrapper';

const rejectMatch = vi.fn(async (_payableId: string, _transactionId: string) => undefined);

vi.mock('@/app/lib/payables-api', () => ({
  payablesApi: { rejectMatch: (payableId: string, rowId: string) => rejectMatch(payableId, rowId) },
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ failedToast: { value: 'Could not refuse the payment' } }),
}));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn() } }));

import { queryKeys } from '@/app/lib/query-keys';
import { usePayableMatchRejection } from './usePayableMatchRejection';

describe('usePayableMatchRejection', () => {
  it('re-reads Reconcile too, so it stops offering the refused row (#2032)', async () => {
    const client = createTestQueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHookWithQuery(() => usePayableMatchRejection('bill-1'), { client });

    await act(async () => {
      result.current.reject('row-1');
    });

    await vi.waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.reconciliation('ws-1') }),
    );
    expect(rejectMatch).toHaveBeenCalledWith('bill-1', 'row-1');
  });
});
