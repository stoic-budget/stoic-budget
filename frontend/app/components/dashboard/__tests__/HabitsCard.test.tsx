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
    // Both amounts hide in privacy mode; the words around them stay.
    expect(screen.getByText('$12.00')).toHaveClass('seneca-private');
    const average = screen.getByText('$30.00');
    expect(average).toHaveClass('seneca-private');
    expect(average.parentElement).toHaveTextContent('Average month: $30.00 · Days without: 4');
    expect(screen.getByRole('link', { name: /All habits/ })).toHaveAttribute(
      'href',
      expect.stringContaining('/subscriptions/habits'),
    );
  });

  it('prefills the earliest day a habit lacks a rate', async () => {
    api.get.mockResolvedValue(apiResponse([{ ...habit, thisMonth: null, missing: [{ currency: 'XTS', firstDay: '2026-03-09' }, { currency: 'XTT', firstDay: '2026-03-04' }] }]));
    renderWithQuery(<HabitsCard />);

    await screen.findByText('Example Habit');
    expect(screen.getByRole('status').querySelector('a')).toHaveAttribute('href', '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04');
  });

  it('draws nothing for someone without habits', async () => {
    api.get.mockResolvedValue(apiResponse([]));
    const { container } = renderWithQuery(<HabitsCard />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
