// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type Workspace, WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { OverviewMonthProvider } from './overview-month';
import { SectionSpanProvider } from './section-span';
import { WorkspaceActivityCard } from './WorkspaceActivityCard';

const apiGet = vi.hoisted(() => vi.fn());
const members = vi.hoisted(() => ({ value: [] as Array<{ memberId: string }> }));

vi.mock('@/app/lib/api', () => ({ default: { get: apiGet } }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/components/transactions/hooks/useWorkspaceMembers', () => ({
  useHouseholdMembers: () => members.value,
}));

const entry = (overrides: Record<string, unknown> = {}) => ({
  id: 'e-1',
  actorName: 'Partner',
  actorType: 'user',
  action: 'update',
  entityType: 'transaction',
  entityId: 'tx-1',
  description: 'Changed: category',
  descriptionKey: null,
  descriptionParams: null,
  createdAt: '2026-10-05T10:00:00.000Z',
  ...overrides,
});

describe('WorkspaceActivityCard', () => {
  beforeEach(() => {
    apiGet.mockReset();
    members.value = [];
  });

  it('renders nothing for a workspace of one', () => {
    // Every line would say "you did this", which the dashboard already shows.
    const { container } = renderWithQuery(<WorkspaceActivityCard />);
    expect(container.textContent).toBe('');
    expect(apiGet).not.toHaveBeenCalled();
  });

  it('names who made each move once there is a household', async () => {
    members.value = [{ memberId: 'm-1' }, { memberId: 'm-2' }];
    apiGet.mockResolvedValue({ data: { items: [entry()] } });

    const { container } = renderWithQuery(<WorkspaceActivityCard />);

    await waitFor(() => expect(container.textContent).toContain('Partner'));
    expect(container.textContent).toContain('Changed: category');
  });

  it('on the Overview asks for its month only and names it under the title', async () => {
    members.value = [{ memberId: 'm-1' }, { memberId: 'm-2' }];
    apiGet.mockResolvedValue({ data: { items: [entry()] } });
    const month = '2026-03';

    const { container } = renderWithQuery(
      <OverviewMonthProvider value={month}>
        <WorkspaceActivityCard />
      </OverviewMonthProvider>,
    );

    // The month's name in the reader's language, whatever it is in this test.
    await waitFor(() => expect(container.textContent).toContain('2026'));
    expect(apiGet).toHaveBeenCalledWith(
      '/audit-events/activity',
      expect.objectContaining({ params: expect.objectContaining({ month }) }),
    );
  });

  it('says so when nothing has happened', async () => {
    members.value = [{ memberId: 'm-1' }, { memberId: 'm-2' }];
    apiGet.mockResolvedValue({ data: { items: [] } });

    const { container } = renderWithQuery(<WorkspaceActivityCard />);

    await waitFor(() => expect(apiGet).toHaveBeenCalled());
    expect(container.textContent).toContain('Nobody has changed anything yet');
  });

  it('falls back to the action when an event has no description', async () => {
    members.value = [{ memberId: 'm-1' }, { memberId: 'm-2' }];
    apiGet.mockResolvedValue({ data: { items: [entry({ description: null })] } });

    const { container } = renderWithQuery(<WorkspaceActivityCard />);

    await waitFor(() => expect(container.textContent).toContain('update transaction'));
  });

  it('shows five moves at half width and all sixteen it asked for with the row to itself', async () => {
    members.value = [{ memberId: 'm-1' }, { memberId: 'm-2' }];
    apiGet.mockResolvedValue({
      data: {
        items: Array.from({ length: 16 }, (_, index) =>
          entry({ id: `e-${index}`, description: `Move ${index}` }),
        ),
      },
    });
    const count = (text: string) => (text.match(/Move \d+/g) ?? []).length;

    const half = renderWithQuery(
      <SectionSpanProvider value={6}>
        <WorkspaceActivityCard />
      </SectionSpanProvider>,
    );
    await waitFor(() => expect(count(half.container.textContent ?? '')).toBe(5));
    expect(apiGet).toHaveBeenCalledWith(
      '/audit-events/activity',
      expect.objectContaining({ params: { limit: 16 } }),
    );
    half.unmount();

    const full = renderWithQuery(
      <SectionSpanProvider value={12}>
        <WorkspaceActivityCard />
      </SectionSpanProvider>,
    );
    await waitFor(() => expect(count(full.container.textContent ?? '')).toBe(16));
  });

  it.each([
    ['owner', true],
    ['admin', true],
    ['member', false],
    ['viewer', false],
  ])('links to the full log for the %s only if the log is theirs to open', async (role, linked) => {
    members.value = [{ memberId: 'm-1' }, { memberId: 'm-2' }];
    apiGet.mockResolvedValue({ data: { items: [entry()] } });
    const context = {
      currentWorkspace: { id: 'ws-1', memberRole: role } as Workspace,
    } as React.ContextType<typeof WorkspaceDataContext>;

    const { container } = renderWithQuery(
      <WorkspaceDataContext.Provider value={context}>
        <WorkspaceActivityCard />
      </WorkspaceDataContext.Provider>,
    );

    await waitFor(() => expect(container.textContent).toContain('Partner'));
    expect(screen.queryByRole('link')?.getAttribute('href') ?? null).toBe(linked ? '/audit' : null);
  });
});
