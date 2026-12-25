// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import toast from 'react-hot-toast';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CategorizationRule,
  CategoryItem,
  CategoryUsageCounts,
} from '@/app/lib/contracts';
import { apiResponse } from '@/app/test/api-response';
import { budgetItem, categoryItem, categoryRef } from '@/app/test/fixtures/contracts';
import { createTestQueryClient, renderWithQuery } from '@/app/test/query-wrapper';
import '@/app/components/dashboard/test-setup';
import CategoriesPage from './page';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), delete: vi.fn(), post: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'w1' } }),
}));
vi.mock('react-hot-toast', () => ({
  default: { error: vi.fn(), success: vi.fn(), loading: vi.fn() },
}));

const parsingCategory = categoryItem({
  id: 'cat-parsing',
  name: 'ACME Delivery',
  source: 'parsing',
});
const systemCategory = categoryItem({
  id: 'cat-system',
  name: 'Аренда',
  isSystem: true,
  source: 'system',
});
const customCategory = categoryItem({ id: 'cat-custom', name: 'Garden Supplies' });

function serve(
  categories: CategoryItem[],
  usage: CategoryUsageCounts = {},
  around: { budgets?: unknown[] | 'pending'; rules?: CategorizationRule[] } = {},
) {
  api.get.mockImplementation((url: string) => {
    if (url === '/categories') return Promise.resolve(apiResponse(categories));
    if (url === '/budgets') {
      if (around.budgets === 'pending') return new Promise(() => undefined);
      return Promise.resolve(apiResponse(around.budgets ?? []));
    }
    if (url === '/categorization-rules') {
      const rules = around.rules ?? [];
      return Promise.resolve(apiResponse({ data: rules, total: rules.length }));
    }
    if (url === '/categories/usage/counts') return Promise.resolve(apiResponse(usage));
    const usageOne = /^\/categories\/(.+)\/usage-count$/.exec(url);
    if (usageOne) {
      return Promise.resolve(
        apiResponse(usage[usageOne[1]] ?? { transactions: 0, statements: 0, total: 0 }),
      );
    }
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
}

const parentCategory = categoryItem({
  id: 'cat-parent',
  name: 'Hobbies Parent',
  children: [
    categoryRef({ id: 'cat-child-1', name: 'Hobbies Child', parentId: 'cat-parent' }),
    categoryRef({ id: 'cat-child-2', name: 'Hobbies Other Child', parentId: 'cat-parent' }),
  ],
});
const parentRefusal =
  'Hobbies Parent has subcategories: Hobbies Child, Hobbies Other Child. Delete them or merge them into another category first.';

const refusedWith = (status: number, data: unknown) =>
  new AxiosError('Request failed', 'ERR_BAD_RESPONSE', undefined, undefined, {
    status,
    statusText: String(status),
    headers: {},
    config: { headers: new AxiosHeaders() },
    data,
  });

async function openMenu(name: string) {
  fireEvent.click(await screen.findByRole('button', { name: `Actions: ${name}` }));
}

describe('CategoriesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.put.mockResolvedValue(apiResponse({}));
    api.delete.mockResolvedValue(apiResponse({}));
  });

  it('marks parsing categories as parsing and system ones with a lock', async () => {
    serve([parsingCategory, systemCategory]);
    renderWithQuery(<CategoriesPage />);

    expect(await screen.findByText(parsingCategory.name)).toBeInTheDocument();
    expect(screen.getByText('Parsing data')).toBeInTheDocument();
    expect(screen.getAllByLabelText('System')).toHaveLength(1);
  });

  it('localizes system category names but keeps parsed names as they came', async () => {
    const parsedName = 'Зарплаты сотрудникам';
    serve([systemCategory, categoryItem({ id: 'cat-raw', name: parsedName, source: 'parsing' })]);
    renderWithQuery(<CategoriesPage />);

    expect(await screen.findByText('Rent')).toBeInTheDocument();
    expect(screen.getByText(parsedName)).toBeInTheDocument();
    expect(screen.queryByText(systemCategory.name)).not.toBeInTheDocument();
  });

  it('uses theme surfaces, not white or slate rows', async () => {
    serve([parsingCategory]);
    const { container } = renderWithQuery(<CategoriesPage />);

    await screen.findByText(parsingCategory.name);
    expect(container.innerHTML).not.toContain('bg-white');
    expect(container.innerHTML).not.toContain('bg-slate-50');
  });

  it('shows the last activity and how often a category was used', async () => {
    serve([customCategory, parsingCategory], {
      [customCategory.id]: { transactions: 3, statements: 0, total: 3, lastUsedAt: '2026-03-14' },
    });
    renderWithQuery(<CategoriesPage />);

    expect(await screen.findByText('3 uses')).toBeInTheDocument();
    expect(screen.getByText('Never')).toBeInTheDocument();
  });

  it('filters the list by the search in the name header', async () => {
    serve([parsingCategory, customCategory]);
    renderWithQuery(<CategoriesPage />);

    await screen.findByText(customCategory.name);
    fireEvent.change(screen.getByLabelText('Find category'), { target: { value: 'garden' } });

    expect(screen.getByText(customCategory.name)).toBeInTheDocument();
    expect(screen.queryByText(parsingCategory.name)).not.toBeInTheDocument();
  });

  it('offers delete only for custom categories', async () => {
    serve([systemCategory, customCategory]);
    renderWithQuery(<CategoriesPage />);

    await openMenu('Аренда');
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    await openMenu(customCategory.name);
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
  });

  it('deletes a custom category after the confirmation', async () => {
    serve([customCategory]);
    renderWithQuery(<CategoriesPage />);

    await openMenu(customCategory.name);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(await screen.findByText('Delete category?')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(api.delete).toHaveBeenCalledWith(`/categories/${customCategory.id}`));
  });

  // #1359 / #1362: the dialog said only that rows lose their category, then the budget was gone too.
  const rule = (id: string, categoryId: string): CategorizationRule => ({
    id,
    name: `Rule ${id}`,
    description: null,
    conditions: [{ field: 'counterparty_name', operator: 'contains', value: 'ACME Seeds' }],
    matchMode: 'all',
    result: { categoryId },
    priority: 0,
    isActive: true,
    groupId: null,
    matchCount: 0,
    lastMatchedAt: null,
    createdAt: '2026-09-01T10:00:00.000Z',
    updatedAt: '2026-09-01T10:00:00.000Z',
  });
  const garden = categoryRef({ id: customCategory.id, name: customCategory.name });
  const elsewhere = categoryRef({ id: 'cat-other', name: 'Other things' });

  it('names the budgets and counts the rules a delete takes along, and only those', async () => {
    serve([customCategory], {}, {
      budgets: [
        budgetItem({ id: 'budget-1', name: 'Garden', category: garden }),
        budgetItem({ id: 'budget-2', name: 'Elsewhere', category: elsewhere }),
      ],
      rules: [rule('rule-1', customCategory.id), rule('rule-2', elsewhere.id)],
    });
    renderWithQuery(<CategoriesPage />);

    await openMenu(customCategory.name);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    expect(await screen.findByText(/Its budgets go with it: Garden\./)).toBeInTheDocument();
    expect(await screen.findByText(/Rules that file into it: 1\./)).toBeInTheDocument();
  });

  // String.replace reads `$&` and `$$` in a replacement string as patterns.
  it('names a budget with a dollar sign as it is written', async () => {
    const name = 'US$$ fund $&';
    serve([customCategory], {}, { budgets: [budgetItem({ id: 'budget-1', name, category: garden })] });
    renderWithQuery(<CategoriesPage />);

    await openMenu(customCategory.name);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    await waitFor(() => expect(document.body.textContent).toContain(`go with it: ${name}.`));
  });

  it('does not offer Delete before it knows what goes with the category', async () => {
    serve([customCategory], {}, { budgets: 'pending' });
    renderWithQuery(<CategoriesPage />);

    await openMenu(customCategory.name);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    expect(await screen.findByText('Delete category?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  // #1727: a category with subcategories was offered for deletion, then refused with "Failed to delete category".
  it('says a category with subcategories cannot go before its subcategories, and offers no Delete', async () => {
    serve([parentCategory]);
    const client = createTestQueryClient();
    renderWithQuery(<CategoriesPage />, { client });

    await openMenu(parentCategory.name);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    expect(await screen.findByText(parentRefusal)).toBeInTheDocument();
    expect(screen.queryByText(/left without one/)).not.toBeInTheDocument();
    // Only once what the delete takes along is known: Delete is off while that loads anyway.
    const fetched = (url: string) => api.get.mock.calls.some(([called]) => called === url);
    await waitFor(() => {
      expect(fetched('/budgets') && fetched('/categorization-rules')).toBe(true);
      expect(client.isFetching()).toBe(0);
    });
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
  });

  it('shows Merge off for a category with subcategories, with the reason under it', async () => {
    serve([parentCategory, customCategory]);
    renderWithQuery(<CategoriesPage />);

    await openMenu(parentCategory.name);
    const merge = screen.getByRole('menuitem', { name: /Merge into/ });

    expect(merge).toHaveAttribute('aria-disabled', 'true');
    expect(merge).toHaveTextContent(parentRefusal);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    await openMenu(customCategory.name);
    expect(screen.getByRole('menuitem', { name: 'Merge into…' })).not.toHaveAttribute(
      'aria-disabled',
    );
  });

  // #1692: the only feedback for a refused delete was "Failed to delete category".
  it.each([
    [
      'the reason the server gives',
      refusedWith(409, {
        error: {
          code: 'CATEGORY_HAS_SUBCATEGORIES',
          params: { name: customCategory.name, names: 'Seeds' },
        },
      }),
      'Garden Supplies has subcategories: Seeds. Delete them or merge them into another category first.',
    ],
    // Never the transport's text or an untranslated English server message.
    ['the fallback for a lost connection', new AxiosError('Network Error', 'ERR_NETWORK'), 'Failed to delete category'],
    [
      'the fallback for a server fault',
      refusedWith(500, { error: { code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error' } }),
      'Failed to delete category',
    ],
  ])('shows %s when a delete is refused', async (_case, error, shown) => {
    serve([customCategory]);
    api.delete.mockRejectedValue(error);
    renderWithQuery(<CategoriesPage />);

    await openMenu(customCategory.name);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(shown));
  });

  it('asks before disabling a category that is in use', async () => {
    serve([customCategory], {
      [customCategory.id]: { transactions: 2, statements: 1, total: 3 },
    });
    renderWithQuery(<CategoriesPage />);

    await openMenu(customCategory.name);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Disable' }));

    expect(await screen.findByText('2 transactions')).toBeInTheDocument();
    expect(screen.getByText('1 statement')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(`/categories/${customCategory.id}`, {
        isEnabled: false,
      }),
    );
  });

  it('disables an unused category straight away', async () => {
    serve([customCategory]);
    renderWithQuery(<CategoriesPage />);

    await openMenu(customCategory.name);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Disable' }));

    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(`/categories/${customCategory.id}`, {
        isEnabled: false,
      }),
    );
  });

  it('shows an empty state with a create button when there are no categories', async () => {
    serve([]);
    renderWithQuery(<CategoriesPage />);

    expect(await screen.findByText('Create a category to group your transactions.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Create a new category' }).length).toBeGreaterThan(0);
  });
});
