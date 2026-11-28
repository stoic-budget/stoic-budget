// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Habit } from '@/app/lib/contracts';
import { apiResponse } from '@/app/test/api-response';
import { renderWithQuery } from '@/app/test/query-wrapper';
import '../test-setup';
import { HabitsCard } from '../HabitsCard';

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'w1' } }),
}));
vi.mock('@/app/lib/icon-catalog-api', () => ({
  fetchIconNodes: () => Promise.resolve({}),
  fetchIconWords: () => Promise.resolve({}),
}));

const habit: Habit = {
  id: 'habit-1',
  name: 'Example Habit',
  icon: 'lucide:cigarette',
  currency: 'USD',
  thisMonth: 12,
  averageMonth: 30,
  lastDate: '2026-03-01',
  daysSince: 4,
  months: [],
  payees: [],
};

describe('HabitsCard', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lists each habit: this month, an average month and the days without', async () => {
    api.get.mockResolvedValue(apiResponse([habit]));
    renderWithQuery(<HabitsCard />);

    expect(await screen.findByText('Example Habit')).toBeInTheDocument();
    expect(screen.getByText('$12.00')).toBeInTheDocument();
    expect(screen.getByText('Average month: $30.00 · 4 days without')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /All habits/ })).toHaveAttribute(
      'href',
      expect.stringContaining('/subscriptions/habits'),
    );
  });

  it('draws nothing for someone without habits', async () => {
    api.get.mockResolvedValue(apiResponse([]));
    const { container } = renderWithQuery(<HabitsCard />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
