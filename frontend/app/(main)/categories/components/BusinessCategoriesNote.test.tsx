// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Category } from '../category-labels';
import { BusinessCategoriesNote } from './BusinessCategoriesNote';

const state = vi.hoisted(() => ({
  profile: 'home' as 'home' | 'business',
  put: vi.fn(),
  cache: vi.fn(),
}));

vi.mock('@/app/i18n', () => ({
  useIntlayer: () =>
    new Proxy({}, { get: (_, key: string) => ({ value: key, toString: () => key }) }),
}));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { settings: { profile: state.profile } } }),
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'workspace-1' }));
vi.mock('@/app/lib/api', () => ({ default: { put: state.put } }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ setQueryData: state.cache }),
}));

const category = (patch: Partial<Category>): Category =>
  ({ id: 'c', isSystem: true, isEnabled: true, systemKey: null, ...patch }) as Category;
const rows = [
  category({ id: 'ads', systemKey: 'advertising', isEnabled: false }),
  category({ id: 'pay', systemKey: 'payroll', isEnabled: false }),
  category({ id: 'food', systemKey: 'groceries', isEnabled: false }),
  category({ id: 'sales', systemKey: 'sales', isEnabled: true }),
];

describe('BusinessCategoriesNote', () => {
  beforeEach(() => {
    state.profile = 'home';
    state.put.mockReset().mockResolvedValue({});
    state.cache.mockReset();
  });

  it('turns on only the business-only categories that are off', async () => {
    render(<BusinessCategoriesNote categories={rows} />);
    fireEvent.click(screen.getByRole('button', { name: 'turnOn' }));
    await waitFor(() => expect(state.cache).toHaveBeenCalled());
    expect(state.put.mock.calls.map(call => call[0]).sort()).toEqual([
      '/categories/ads',
      '/categories/pay',
    ]);
  });

  it('says nothing in a business workspace, or when nothing is off', () => {
    state.profile = 'business';
    const { container, rerender } = render(<BusinessCategoriesNote categories={rows} />);
    expect(container.textContent).toBe('');
    state.profile = 'home';
    rerender(<BusinessCategoriesNote categories={[rows[3] as Category]} />);
    expect(container.textContent).toBe('');
  });
});
