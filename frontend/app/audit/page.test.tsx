// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Workspace, WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';
import type { AuditEvent } from '@/lib/api/audit';

const loader = vi.hoisted(() => ({ events: [] as AuditEvent[] }));
const auth = vi.hoisted(() => ({ user: { role: 'user' } as { role: string } | null }));

vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@/app/components/transactions/hooks/useWorkspaceMembers', () => ({
  useSelfMemberId: () => 'member-1',
}));

vi.mock('./hooks/useAuditLoader', () => ({
  useAuditLoader: () => ({
    events: loader.events,
    total: loader.events.length,
    page: 1,
    limit: 50,
    isPending: false,
    isFetching: false,
    error: null,
    filters: {},
    setPage: vi.fn(),
    setLimit: vi.fn(),
    setFilters: vi.fn(),
    reload: vi.fn(),
  }),
}));
vi.mock('./components/AuditFilterBar', () => ({ AuditFilterBar: () => null }));
vi.mock('@/app/components/ui/drawer-shell', () => ({
  DrawerShell: ({ children, isOpen }: { children: React.ReactNode; isOpen: boolean }) =>
    isOpen ? <div>{children}</div> : null,
}));

import AuditPage from './page';

const entry = (over: Partial<AuditEvent>): AuditEvent => ({
  id: 'event-1',
  workspaceId: 'workspace-1',
  createdAt: '2026-11-28T12:00:00.000Z',
  actorType: 'user',
  actorId: 'user-1',
  actorLabel: 'Member One',
  entityType: 'transaction',
  entityId: 'transaction-1',
  action: 'delete',
  diff: { before: { counterpartyName: 'ACME Store' }, after: null },
  description: 'Deleted: transaction',
  meta: null,
  batchId: null,
  severity: 'info',
  isUndoable: true,
  ...over,
});

const renderAs = (memberRole: string, events: AuditEvent[]) => {
  loader.events = events;
  const workspace = { kind: 'standard', memberRole } as Workspace;
  render(
    <WorkspaceDataContext.Provider
      value={{ currentWorkspace: workspace, workspaces: [], loading: false, error: null }}
    >
      <AuditPage />
    </WorkspaceDataContext.Provider>,
  );
};

const rowRollbacks = () => screen.queryAllByRole('button', { name: 'Rollback' });

/** The activity log hands its rollback only to whom the API lets roll back (#1774). */
describe('Activity log page rollback', () => {
  afterEach(cleanup);

  it.each(['owner', 'admin'])('offers a workspace %s a rollback on the row and in the drawer', role => {
    renderAs(role, [entry({})]);
    expect(rowRollbacks()).toHaveLength(1);

    fireEvent.click(screen.getByText('Member One'));
    expect(screen.getByRole('button', { name: 'Roll back change' })).toBeTruthy();
  });

  it.each(['member', 'viewer'])('offers a workspace %s no rollback anywhere', role => {
    renderAs(role, [entry({})]);
    expect(rowRollbacks()).toHaveLength(0);

    fireEvent.click(screen.getByText('Member One'));
    expect(screen.queryByRole('button', { name: 'Roll back change' })).toBeNull();
  });

  const renamed = entry({
    id: 'event-2',
    entityType: 'workspace',
    entityId: 'workspace-1',
    action: 'update',
    diff: { before: { name: 'Example Books' }, after: { name: 'Example Ledger' } },
  });

  it('offers the owner a rollback of a rename', () => {
    renderAs('owner', [renamed]);
    expect(rowRollbacks()).toHaveLength(1);
  });

  it('offers the owner no rollback of a tax jurisdiction entry', () => {
    renderAs('owner', [
      entry({
        ...renamed,
        diff: { before: { taxJurisdiction: null }, after: { taxJurisdiction: 'DE' } },
      }),
    ]);
    expect(rowRollbacks()).toHaveLength(0);

    fireEvent.click(screen.getByText('Member One'));
    expect(screen.queryByRole('button', { name: 'Roll back change' })).toBeNull();
  });

  it('offers an admin no rollback of a change to the workspace itself', () => {
    renderAs('admin', [renamed]);
    expect(rowRollbacks()).toHaveLength(0);

    fireEvent.click(screen.getByText('Member One'));
    expect(screen.queryByRole('button', { name: 'Roll back change' })).toBeNull();
  });
});
