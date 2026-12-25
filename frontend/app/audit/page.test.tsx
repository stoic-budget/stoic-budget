// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Workspace, WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';
import type { AuditEvent } from '@/lib/api/audit';

const loader = vi.hoisted(() => ({ events: [] as AuditEvent[] }));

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
  canRollBack: true,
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

/** The activity log offers a rollback exactly where the API says it works (#1774). */
describe('Activity log page rollback', () => {
  afterEach(cleanup);

  it('offers a rollback the API allows, on the row and in the drawer', () => {
    renderAs('owner', [entry({})]);
    expect(rowRollbacks()).toHaveLength(1);

    fireEvent.click(screen.getByText('Member One'));
    expect(screen.getByRole('button', { name: 'Roll back change' })).toBeTruthy();
  });

  it('offers no rollback the API refuses, such as an amount edit', () => {
    const amountEdit = entry({
      action: 'update',
      diff: { before: { amount: '24.00' }, after: { amount: '42.00' } },
      meta: { updatedFields: ['amount'] },
      canRollBack: false,
    });
    renderAs('owner', [amountEdit]);
    expect(rowRollbacks()).toHaveLength(0);

    fireEvent.click(screen.getByText('Member One'));
    expect(screen.queryByRole('button', { name: 'Roll back change' })).toBeNull();
  });

  it('offers nothing inside a past version', () => {
    loader.events = [entry({})];
    const version = { kind: 'version', memberRole: 'owner' } as Workspace;
    render(
      <WorkspaceDataContext.Provider
        value={{ currentWorkspace: version, workspaces: [], loading: false, error: null }}
      >
        <AuditPage />
      </WorkspaceDataContext.Provider>,
    );
    expect(rowRollbacks()).toHaveLength(0);
  });
});
