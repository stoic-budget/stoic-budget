// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditEvent } from '@/lib/api/audit';
import type { RollbackState } from '../hooks/useAuditRollback';
import { AuditEventDrawer } from './AuditEventDrawer';
import { AuditEventModal } from './AuditEventModal';
import { AuditRollbackModal } from './AuditRollbackModal';

vi.mock('@/app/components/ui/drawer-shell', () => ({
  DrawerShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const deleted: AuditEvent = {
  id: 'event-1',
  workspaceId: 'workspace-1',
  createdAt: '2026-11-28T12:00:00.000Z',
  actorType: 'user',
  actorId: 'user-1',
  actorLabel: 'Member One',
  entityType: 'transaction',
  entityId: 'transaction-1',
  action: 'delete',
  diff: { before: { counterpartyName: 'ACME Store', amount: '30.0000' }, after: null },
  description: 'Deleted: transaction',
  meta: null,
  batchId: null,
  severity: 'info',
  isUndoable: true,
};
const edited: AuditEvent = { ...deleted, action: 'update', diff: null };
const DELETE_NOTE = /tags, attachments, notes/i;

const rollbackOf = (event: AuditEvent): RollbackState => ({
  rollbackTarget: event,
  rollbackLoading: false,
  rollbackError: null,
  handleRollback: vi.fn(),
  confirmRollback: vi.fn(async () => undefined),
  cancelRollback: vi.fn(),
});

/**
 * Rollback is offered only where the page passes it, which it does for the
 * workspace's owner and admins (#1774); a deleted transaction says what does
 * not come back with it.
 */
describe('Rollback offer', () => {
  afterEach(cleanup);

  it('the drawer has no Rollback button when the page does not offer it', () => {
    render(<AuditEventDrawer event={deleted} open onClose={() => undefined} />);
    expect(screen.queryByRole('button', { name: 'Roll back change' })).toBeNull();
  });

  it('the drawer shows Rollback when the page offers it', () => {
    render(
      <AuditEventDrawer event={deleted} open onClose={() => undefined} onRollback={vi.fn()} />,
    );
    expect(screen.getByRole('button', { name: 'Roll back change' })).toBeTruthy();
  });

  it('the event window neither offers nor promises a rollback it cannot give', () => {
    render(<AuditEventModal event={deleted} isOpen onClose={() => undefined} />);
    expect(screen.queryByRole('button', { name: 'Rollback' })).toBeNull();
    expect(screen.queryByText(/can be rolled back/i)).toBeNull();
    expect(screen.queryByText(DELETE_NOTE)).toBeNull();
  });

  it('the event window names what a deleted transaction does not get back', () => {
    render(
      <AuditEventModal event={deleted} isOpen onClose={() => undefined} onRollback={vi.fn()} />,
    );
    expect(screen.getByText(DELETE_NOTE)).toBeTruthy();
  });

  it('the confirm names what a deleted transaction does not get back, and only for a delete', () => {
    const { unmount } = render(<AuditRollbackModal rollback={rollbackOf(deleted)} />);
    expect(screen.getByText(DELETE_NOTE).textContent).toMatch(/amount, date, category/);
    unmount();

    render(<AuditRollbackModal rollback={rollbackOf(edited)} />);
    expect(screen.queryByText(DELETE_NOTE)).toBeNull();
  });
});
