import type { AuditEvent } from '@/lib/api/audit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ParserHealth } from '@/app/lib/contracts';
import { systemHealth } from '@/app/test/fixtures/contracts';
import { type Workspace, WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';

const fetchAuditEvents = vi.hoisted(() => vi.fn());
const apiQueryDecoded = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ user: { role: 'user' } as { role: string } | null }));

vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@/app/components/transactions/hooks/useWorkspaceMembers', () => ({
  useSelfMemberId: () => 'member-1',
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'workspace-1' }));
vi.mock('@/app/lib/query-fn-schema', () => ({ apiQueryDecoded }));

vi.mock('@/lib/api/audit', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/api/audit')>()),
  fetchAuditEvents,
}));

// Imported once at collection: a dynamic import inside a test spends its
// timeout on the module graph under a loaded run.
import AdminPage from './page';

const auditEvent: AuditEvent = {
  id: 'event-1',
  workspaceId: 'workspace-1',
  createdAt: '2026-02-01T12:00:00.000Z',
  actorType: 'user',
  actorId: 'user-1',
  actorLabel: 'Member One',
  entityType: 'transaction',
  entityId: 'txn-123',
  action: 'update',
  description: 'Changed the transaction amount',
  diff: {
    before: { amount: 10 },
    after: { amount: 20 },
  },
  meta: { updatedFields: ['amount'] },
  batchId: null,
  severity: 'warn',
  isUndoable: true,
};

const parserHealth: ParserHealth = {
  since: '2026-01-01T00:00:00.000Z',
  banks: [
    {
      bank: 'other',
      statements: 4,
      needsReview: 0,
      errors: 1,
      declined: 0,
      reasons: [],
      layouts: [],
    },
  ],
};

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0));

const renderPage = async (memberRole?: string) => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const workspace = memberRole ? ({ kind: 'standard', memberRole } as Workspace) : null;
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WorkspaceDataContext.Provider
          value={{ currentWorkspace: workspace, workspaces: [], loading: false, error: null }}
        >
          <AdminPage />
        </WorkspaceDataContext.Provider>
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await flushPromises();
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
};

/** Opens the event window of the first row and answers whether it offers a rollback. */
const offersRollback = async (container: HTMLElement): Promise<boolean> => {
  const row = container.querySelector<HTMLButtonElement>('.audit-timeline-card .audit-body');
  await act(async () => {
    row?.click();
    await flushPromises();
  });
  return [...document.body.querySelectorAll('button')].some(
    button => button.textContent?.trim() === 'Rollback',
  );
};

describe('AdminPage', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    fetchAuditEvents.mockReset();
    apiQueryDecoded.mockReset();
    fetchAuditEvents.mockResolvedValue({ data: [], total: 0, page: 1, limit: 50 });
    apiQueryDecoded.mockImplementation(async ({ url }: { url: string }) =>
      url === '/parsing/health' ? parserHealth : systemHealth({ level: 'ok' }),
    );
    auth.user = { role: 'user' };
  });

  it('lists the activity on one line an event: who, did what, to what', async () => {
    fetchAuditEvents.mockResolvedValue({ data: [auditEvent], total: 1, page: 1, limit: 50 });
    const { container, unmount } = await renderPage();

    expect(fetchAuditEvents).toHaveBeenCalledWith({ page: 1, limit: 50 });
    expect(container.querySelector('.audit-filter-bar input.audit-search')).toBeTruthy();
    const items = container.querySelectorAll('.audit-timeline-card .audit-item');
    expect(items).toHaveLength(1);
    expect(items[0]?.querySelector('.audit-actor')?.textContent).toBe(auditEvent.actorLabel);
    unmount();
  });

  it('shows the server administrator, and no one else, how parsing and the server are', async () => {
    auth.user = { role: 'admin' };
    const admin = await renderPage();
    const parsingRow = admin.container.querySelector('a[href="/admin/parsing"]');
    const healthRow = admin.container.querySelector('a[href="/admin/health"]');
    // Even a failed statement is "worth a look": "not working" is for outages. The server is fine.
    expect(parsingRow?.textContent).toBe('Parser healthWorth a look');
    expect(healthRow?.textContent).toBe('Server healthWorking');
    admin.unmount();

    auth.user = { role: 'user' };
    apiQueryDecoded.mockClear();
    const member = await renderPage();
    expect(member.container.querySelector('a[href="/admin/parsing"]')).toBeNull();
    expect(apiQueryDecoded).not.toHaveBeenCalled();
    member.unmount();
  });

  it('says a check failed instead of passing off its last answer as current', async () => {
    auth.user = { role: 'admin' };
    apiQueryDecoded.mockImplementation(async () => {
      throw new Error('Request failed');
    });
    const admin = await renderPage();
    // Neither row may read "Working" when its check did not answer.
    expect(admin.container.querySelector('a[href="/admin/parsing"]')?.textContent).toBe(
      'Parser healthUnknown',
    );
    expect(admin.container.querySelector('a[href="/admin/health"]')?.textContent).not.toContain(
      'Working',
    );
    admin.unmount();
  });

  it('links the server administrator to user management', async () => {
    auth.user = { role: 'admin' };
    const { container, unmount } = await renderPage();

    expect(container.querySelector('a[href="/admin/users"]')).not.toBeNull();
    await unmount();
  });

  // #1774: the event window offers a rollback only where the API allows it.
  it.each([
    ['owner', true],
    ['admin', true],
    ['member', false],
    ['viewer', false],
  ])('offers a workspace %s a rollback in the event window: %s', async (role, offered) => {
    fetchAuditEvents.mockResolvedValue({ data: [auditEvent], total: 1, page: 1, limit: 50 });
    const { container, unmount } = await renderPage(role);

    expect(await offersRollback(container)).toBe(offered);
    unmount();
  });

  it('offers the owner no rollback of entries the API keeps to the server admin', async () => {
    const adopted = {
      ...auditEvent,
      entityType: 'workspace',
      entityId: 'workspace-1',
      diff: { before: { taxJurisdiction: null }, after: { taxJurisdiction: 'DE' } },
    };
    const categoryEdit = { ...auditEvent, entityType: 'category', entityId: 'category-1' };
    for (const event of [adopted, categoryEdit]) {
      fetchAuditEvents.mockResolvedValue({ data: [event], total: 1, page: 1, limit: 50 });
      const { container, unmount } = await renderPage('owner');
      expect(await offersRollback(container)).toBe(false);
      unmount();
    }
  });

  it('keeps a rollback of a change to the workspace itself to its owner', async () => {
    const renamed = {
      ...auditEvent,
      entityType: 'workspace',
      entityId: 'workspace-1',
      diff: { before: { name: 'Example Books' }, after: { name: 'Example Ledger' } },
    };
    fetchAuditEvents.mockResolvedValue({ data: [renamed], total: 1, page: 1, limit: 50 });
    const asAdmin = await renderPage('admin');
    expect(await offersRollback(asAdmin.container)).toBe(false);
    asAdmin.unmount();

    const asOwner = await renderPage('owner');
    expect(await offersRollback(asOwner.container)).toBe(true);
    asOwner.unmount();
  });
});
