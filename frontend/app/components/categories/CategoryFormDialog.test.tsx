// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiResponse } from '@/app/test/api-response';
import { createTestQueryClient, renderWithQuery } from '@/app/test/query-wrapper';

const mocks = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), error: vi.fn() }));

vi.mock('@/app/lib/api', () => ({
  default: { get: mocks.get, put: mocks.put, post: mocks.post },
}));
vi.mock('react-hot-toast', () => ({ default: { error: mocks.error, success: vi.fn() } }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/components/ui/icon-picker/IconPicker', () => ({ IconPicker: () => null }));

import { CategoryFormDialog } from './CategoryFormDialog';

const refusal = (code: string, message: string) =>
  Object.assign(new Error('Request failed'), {
    isAxiosError: true,
    response: { status: 409, data: { error: { code, message } } },
  });

describe('CategoryFormDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('names a duplicate category name', async () => {
    mocks.post.mockRejectedValue(
      refusal('CATEGORY_NAME_TAKEN', 'Category with this name already exists'),
    );
    renderWithQuery(<CategoryFormDialog open category={null} onClose={() => undefined} />);

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Groceries' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(mocks.error).toHaveBeenCalledWith('Category with this name already exists'),
    );
  });

  // #1363: Pets renamed to Animals, the budget card kept saying "Pets" until a reload.
  it('refreshes the budgets after a rename, since their cards show the name', async () => {
    mocks.put.mockResolvedValue(apiResponse({}));
    const client = createTestQueryClient();
    client.setQueryData(['budgets', 'ws-1'], []);
    renderWithQuery(
      <CategoryFormDialog
        open
        category={{ id: 'cat-1', name: 'Pets', type: 'expense', icon: null }}
        onClose={vi.fn()}
      />,
      { client },
    );

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Animals' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(client.getQueryState(['budgets', 'ws-1'])?.isInvalidated).toBe(true),
    );
  });
});
