// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useCryptoValue } from './useCryptoValue';

const summary = vi.hoisted(() => ({
  portfolioValue: null as number | null,
  unpriced: [] as Array<{ asset: string }>,
}));

vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'workspace-1' }));
vi.mock('@/app/lib/query-fn-schema', () => ({ apiQueryDecoded: async () => summary }));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('useCryptoValue', () => {
  it('keeps a value with no rate unknown, and names the coins with no price', async () => {
    summary.unpriced = [{ asset: 'ZZQX' }];
    const { result } = renderHook(() => useCryptoValue(), { wrapper });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(result.current.value).toBeNull();
    expect(result.current.unpriced).toEqual(['ZZQX']);
  });
});
