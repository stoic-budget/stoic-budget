import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '@/app/lib/api';
import { getQueryClient } from '@/app/lib/query-client';
import { updateWorkspace } from './update-workspace';

vi.mock('@/app/lib/api', () => ({ default: { patch: vi.fn(async () => ({ data: {} })) } }));

const workspace = { id: 'ws-1', currency: 'EUR' };

describe('updateWorkspace', () => {
  const invalidate = vi.spyOn(getQueryClient(), 'invalidateQueries');

  beforeEach(() => {
    invalidate.mockClear();
    vi.mocked(apiClient.patch).mockClear();
  });

  it('asks the dashboard and left to spend again after a new currency', async () => {
    await updateWorkspace(workspace, { name: 'Member One home', currency: 'USD' });

    expect(apiClient.patch).toHaveBeenCalledWith('/workspaces/ws-1', {
      name: 'Member One home',
      currency: 'USD',
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['dashboard'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['budgets', 'ws-1', 'left-to-spend'] });
  });

  it('leaves them be when the currency stays', async () => {
    await updateWorkspace(workspace, { name: 'Member One home', currency: 'EUR' });

    expect(invalidate).not.toHaveBeenCalled();
  });
});
