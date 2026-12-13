// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiResponse } from '@/app/test/api-response';
import { createTestQueryClient, renderWithQuery } from '@/app/test/query-wrapper';
import { CategoryFormDialog } from './CategoryFormDialog';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn() }));
vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'w1' }));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));

describe('CategoryFormDialog', () => {
  // #1363: Pets renamed to Animals, the budget card kept saying "Pets" until a reload.
  it('refreshes the budgets after a rename, since their cards show the name', async () => {
    api.put.mockResolvedValue(apiResponse({}));
    const client = createTestQueryClient();
    client.setQueryData(['budgets', 'w1'], []);
    renderWithQuery(
      <CategoryFormDialog
        open
        category={{ id: 'cat-1', name: 'Pets', type: 'expense', icon: null }}
        onClose={vi.fn()}
      />,
      { client },
    );

    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: 'Animals' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(client.getQueryState(['budgets', 'w1'])?.isInvalidated).toBe(true));
  });
});
