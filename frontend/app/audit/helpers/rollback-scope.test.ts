import { describe, expect, it } from 'vitest';
import type { AuditEvent } from '@/lib/api/audit';
import { canRollBackEntry } from './rollback-scope';

const owner = { role: 'owner', serverAdmin: false, selfMemberId: 'member-1' };
const admin = { role: 'admin', serverAdmin: false, selfMemberId: 'member-2' };
const serverAdmin = { role: 'owner', serverAdmin: true, selfMemberId: 'member-1' };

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
  const edited = entry({
    diff: { before: { description: 'ACME Store' }, after: { description: 'ACME Store - Buds' } },
    meta: { updatedFields: ['description'] },
  });

  it.each([
    ['edit', edited],
    ['delete', entry({ action: 'delete' })],
  ])("offers the owner a transaction's %s", (_label, event) => {
    expect(canRollBackEntry(event, owner)).toBe(true);
    expect(canRollBackEntry(event, admin)).toBe(true);
  });

  it.each([
    ['a tags-only save', entry({})],
    [
      'a goal link',
      entry({ diff: { before: { goalItemId: null }, after: { goalItemId: 'goal-item-1' } } }),
    ],
    ['an entry naming fields but holding no diff', entry({ meta: { updatedFields: ['comments'] } })],
  ])('offers no rollback of %s, which the API refuses', (_label, event) => {
    expect(canRollBackEntry(event, owner)).toBe(false);
    expect(canRollBackEntry(event, serverAdmin)).toBe(false);
  });

  it.each(['update', 'delete'] as const)(
    "offers no rollback of another member's private row (%s), which reads as not found",
    action => {
      const event = entry({
        action,
        diff: { before: { isPrivate: true, ownerMemberId: 'member-1' }, after: null },
        meta: { updatedFields: ['amount'] },
      });
      expect(canRollBackEntry(event, admin)).toBe(false);
      // Its owner may.
      expect(canRollBackEntry(event, owner)).toBe(true);
    },
  );

  it.each([
    ['the settings alone', { settings: { timeZone: 'UTC' } }, { settings: { timeZone: 'Asia/Tokyo' } }],
    ['a crypto coin choice', { cryptoCoin: null }, { cryptoCoin: { ticker: 'EXM' } }],
  ])('offers the server admin no rollback of %s', (_label, before, after) => {
    expect(canRollBackEntry(workspaceChange(before, after), serverAdmin)).toBe(false);
  });

  it("offers the server admin no rollback of the business profile, which is not the workspace's row", () => {
    const profile = { ...workspaceChange({ name: 'A' }, { name: 'B' }), entityId: 'profile-1' };
    expect(canRollBackEntry(profile as AuditEvent, serverAdmin)).toBe(false);
  });

  it("offers the server admin a currency change, which only they may roll back", () => {
    const changed = workspaceChange({ currency: 'EUR' }, { currency: 'USD' });
    expect(canRollBackEntry(changed, serverAdmin)).toBe(true);
    expect(canRollBackEntry(changed, owner)).toBe(false);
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

  it.each([
    ['a tax jurisdiction entry', { taxJurisdiction: null }, { taxJurisdiction: 'DE' }],
    ['an old VAT status entry', { vatStatus: 'exempt' }, { vatStatus: 'registered' }],
  ])('offers nobody a rollback of %s', (_label, before, after) => {
    const event = workspaceChange(before, after);
    expect(canRollBackEntry(event, owner)).toBe(false);
    expect(canRollBackEntry(event, serverAdmin)).toBe(false);
  });

  it('offers nobody a rollback of a balance account change kept under the workspace', () => {
    const event = { ...workspaceChange({ name: 'A' }, { name: 'B' }), meta: { kind: 'balance_property' } };
    expect(canRollBackEntry(event as AuditEvent, owner)).toBe(false);
    expect(canRollBackEntry(event as AuditEvent, serverAdmin)).toBe(false);
  });

  it.each(['member', 'viewer', undefined])('offers a %s nothing', role => {
    expect(canRollBackEntry(edited, { role, serverAdmin: true, selfMemberId: 'member-3' })).toBe(false);
  });
});
