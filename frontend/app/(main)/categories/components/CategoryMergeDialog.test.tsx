// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import toast from 'react-hot-toast';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CategoryMergePreview } from '@/app/lib/contracts';
import { apiResponse } from '@/app/test/api-response';
import { categoryItem } from '@/app/test/fixtures/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import '@/app/components/dashboard/test-setup';
import { CategoryMergeDialog } from './CategoryMergeDialog';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'w1' } }),
}));
vi.mock('react-hot-toast', () => ({
  default: { error: vi.fn(), success: vi.fn(), loading: vi.fn() },
}));
// The themed MUI picker is not what this test is about: a plain select stands in for it.
vi.mock('@/app/components/ui/select', () => ({
  Select: ({
    options,
    value,
    onChange,
    inputProps,
  }: {
    options: Array<{ value: string; label: string }>;
    value: string;
    onChange: (value: string) => void;
    inputProps: { 'aria-label': string };
  }) => (
    <select
      aria-label={inputProps['aria-label']}
      value={value}
      onChange={event => onChange(event.target.value)}
    >
      <option value="" />
      {options.map(option => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));

const source = categoryItem({ id: 'cat-from', name: 'Eating Out' });
const into = categoryItem({ id: 'cat-into', name: 'Restaurants' });
const preview: CategoryMergePreview = {
  transactions: 2,
  statements: 1,
  rules: 0,
  budgets: 0,
  other: 0,
  conflicts: [],
};

const refusedWith = (status: number, data: unknown) =>
  new AxiosError('Request failed', 'ERR_BAD_RESPONSE', undefined, undefined, {
    status,
    statusText: String(status),
    headers: {},
    config: { headers: new AxiosHeaders() },
    data,
  });

describe('CategoryMergeDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockResolvedValue(apiResponse(preview));
  });

  it.each([
    [
      'the reason the server gives',
      refusedWith(409, {
        error: {
          code: 'CATEGORY_HAS_SUBCATEGORIES',
          params: { name: 'Eating Out', names: 'Takeaway' },
        },
      }),
      'Eating Out has subcategories: Takeaway. Delete them or merge them into another category first.',
    ],
    [
      'the fallback for a lost connection',
      new AxiosError('Network Error', 'ERR_NETWORK'),
      'Could not merge the categories',
    ],
    [
      'the fallback for a server fault',
      refusedWith(500, { error: { code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error' } }),
      'Could not merge the categories',
    ],
  ])('shows %s when a merge is refused', async (_case, error, shown) => {
    api.post.mockRejectedValue(error);
    renderWithQuery(
      <CategoryMergeDialog
        source={source}
        categories={[source, into]}
        cancelText="Cancel"
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText('Category to keep'), { target: { value: into.id } });
    await screen.findByText(/Moving: transactions 2/);
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(shown));
    expect(api.post).toHaveBeenCalledWith(`/categories/${source.id}/merge`, {
      intoId: into.id,
      budgets: undefined,
    });
  });
});
