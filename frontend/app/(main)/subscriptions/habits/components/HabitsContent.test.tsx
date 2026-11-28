// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Habit } from '@/app/lib/contracts';
import { apiResponse } from '@/app/test/api-response';
import { renderWithQuery } from '@/app/test/query-wrapper';
import '@/app/components/dashboard/test-setup';
import { HabitsContent } from './HabitsContent';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'w1' } }),
}));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/app/lib/icon-catalog-api', () => ({
  fetchIconNodes: () => Promise.resolve({}),
  fetchIconWords: () => Promise.resolve({}),
}));

const months = Array.from({ length: 12 }, (_, index) => ({
  month: `2026-${String(index + 1).padStart(2, '0')}`,
  amount: index === 11 ? 42.5 : 0,
}));
const smoking: Habit = {
  id: 'habit-1',
  name: 'Example Habit',
  icon: 'lucide:cigarette',
  currency: 'USD',
  thisMonth: 42.5,
  averageMonth: 10,
  lastDate: '2026-12-09',
  daysSince: 6,
  months,
  payees: [{ id: 'payee-1', name: 'Example Kiosk' }],
};

function serve(habits: Habit[]) {
  api.get.mockImplementation((url: string) =>
    url === '/habits'
      ? Promise.resolve(apiResponse(habits))
      : Promise.reject(new Error(`Unexpected GET ${url}`)),
  );
}

describe('HabitsContent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.post.mockResolvedValue(
      apiResponse({ id: 'habit-2', name: 'Smoking', color: null, isPrivate: true, kind: 'habit' }),
    );
    api.delete.mockResolvedValue(apiResponse({ message: 'ok' }));
  });

  it('shows a habit’s month against an average month, the days without and its places', async () => {
    serve([smoking]);
    renderWithQuery(<HabitsContent />);

    const card = await screen.findByRole('article', { name: 'Example Habit' });
    expect(within(card).getByText('$42.50')).toBeInTheDocument();
    expect(within(card).getByText('Average month: $10.00')).toBeInTheDocument();
    expect(within(card).getByText('6 days without')).toBeInTheDocument();
    expect(within(card).getByText('Example Kiosk')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Example Habit' })).toHaveAttribute(
      'href',
      '/tags/habit-1',
    );
  });

  it('stops marking a place when asked', async () => {
    serve([smoking]);
    renderWithQuery(<HabitsContent />);

    fireEvent.click(await screen.findByRole('button', { name: 'Stop marking Example Kiosk' }));
    await waitFor(() =>
      expect(api.delete).toHaveBeenCalledWith('/habits/habit-1/payees/payee-1'),
    );
  });

  it('says what habits are for when there are none, and adds one from a preset', async () => {
    serve([]);
    renderWithQuery(<HabitsContent />);

    expect(await screen.findByText('No habits yet')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Add a habit' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Smoking' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/habits', {
        name: 'Smoking',
        icon: 'lucide:cigarette',
      }),
    );
  });

  it('will not save a habit without a name', async () => {
    serve([]);
    renderWithQuery(<HabitsContent />);

    fireEvent.click((await screen.findAllByRole('button', { name: 'Add a habit' }))[0]);
    expect(await screen.findByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Or name your own'), { target: { value: '   ' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});
