import { describe, expect, it } from 'vitest';
import type { AuditEvent } from '@/lib/api/audit';
import { canRollBackEntry } from './rollback-scope';

const owner = { role: 'owner', serverAdmin: false };
const admin = { role: 'admin', serverAdmin: false };
const serverAdmin = { role: 'owner', serverAdmin: true };

const entry = (over: Partial<AuditEvent>): AuditEvent =>
  ({
    entityType: 'transaction',
    entityId: 'transaction-1',
    workspaceId: 'workspace-1',
    action: 'update',
    diff: null,
    meta: null,
    ...over,
  }) as AuditEvent;

/** A change to the workspace row, as the workspace settings form logs it. */
const workspaceChange = (before: Record<string, unknown>, after: Record<string, unknown>) =>
  entry({
    entityType: 'workspace',
    entityId: 'workspace-1',
    diff: {
      before: { ...before, updatedAt: '2026-11-01T10:00:00.000Z' },
      after: { ...after, updatedAt: '2026-11-02T10:00:00.000Z' },
    } as AuditEvent['diff'],
  });

/** Mirrors the API's rule (`rollbackForWorkspaceRoles`, #1774). */
describe('canRollBackEntry', () => {
  it.each(['update', 'delete'] as const)("offers the owner a transaction's %s", action => {
    expect(canRollBackEntry(entry({ action }), owner)).toBe(true);
    expect(canRollBackEntry(entry({ action }), admin)).toBe(true);
  });

  it.each([
    ['a transaction created (a balance adjustment)', entry({ action: 'create' })],
    ['a category edited', entry({ entityType: 'category' })],
    ['a file attached to a statement', entry({ entityType: 'statement', action: 'create' })],
    ['a table cell edited', entry({ entityType: 'table_cell' })],
  ])('keeps %s to the server administrator', (_label, event) => {
    expect(canRollBackEntry(event, owner)).toBe(false);
    expect(canRollBackEntry(event, serverAdmin)).toBe(true);
  });

  it('offers the owner a rename, and not an admin', () => {
    const renamed = workspaceChange({ name: 'Example Books' }, { name: 'Example Ledger' });
    expect(canRollBackEntry(renamed, owner)).toBe(true);
    expect(canRollBackEntry(renamed, admin)).toBe(false);
  });

  it.each([
    ['the settings (month start, time zone)', { settings: { timeZone: 'UTC' } }, { settings: { timeZone: 'Europe/Berlin' } }],
    ['the currency', { currency: 'EUR' }, { currency: 'USD' }],
    ['a rename together with the settings', { name: 'A', settings: {} }, { name: 'B', settings: { monthStart: 15 } }],
  ])('offers the owner no rollback of %s', (_label, before, after) => {
    expect(canRollBackEntry(workspaceChange(before, after), owner)).toBe(false);
  });

  it('offers no rollback of a tax jurisdiction entry', () => {
    const adopted = workspaceChange({ taxJurisdiction: null }, { taxJurisdiction: 'DE' });
    expect(canRollBackEntry(adopted, owner)).toBe(false);
  });

  it('offers no rollback of a balance account change kept under the workspace', () => {
    const event = { ...workspaceChange({ name: 'A' }, { name: 'B' }), meta: { kind: 'balance_property' } };
    expect(canRollBackEntry(event as AuditEvent, owner)).toBe(false);
  });

  it.each(['member', 'viewer', undefined])('offers a %s nothing', role => {
    expect(canRollBackEntry(entry({}), { role, serverAdmin: true })).toBe(false);
  });
});
