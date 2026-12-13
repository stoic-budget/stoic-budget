// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  get: vi.fn(async () => ({ data: { enabled: true, account: null } })),
  post: vi.fn(),
}));
vi.mock('@/app/lib/api', () => ({ __esModule: true, default: api }));

import { useResuggest } from '@/app/(main)/statements/[id]/edit/hooks/useResuggest';
import type { Transaction } from '@/app/(main)/statements/[id]/edit/editHelpers';
import { demoKnown } from './useDemoStatus';

describe('a first visit to a demo', () => {
  it('asks what the server is before a write of its own, and sends none', async () => {
    const waiting = [{ id: 'row-1', categoryId: null, transactionType: 'expense' }];
    renderHook(() => useResuggest('statement-1', waiting as unknown as Transaction[], vi.fn()));

    await demoKnown();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.post).not.toHaveBeenCalled();
  });
});
