import type { AuditEvent } from '@/lib/api/audit';

/** Who is asking, in the open workspace. */
export interface RollbackAsker {
  /** Their role in the open workspace; none inside a past version, which is read-only. */
  role: string | undefined;
  /** The server's administrator keeps the rollbacks only they could make before. */
  serverAdmin: boolean;
}

/** What the workspace looks like: the only fields its owner may roll back. */
const DISPLAY_FIELDS = new Set([
  'name',
  'description',
  'icon',
  'color',
  'backgroundImage',
  'backgroundAttribution',
  'backgroundSourceUrl',
]);
const BOOKKEEPING = new Set(['id', 'createdAt', 'updatedAt']);

type Entry = Pick<
  AuditEvent,
  'entityType' | 'entityId' | 'workspaceId' | 'action' | 'diff' | 'meta'
>;

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/** The fields a change to the workspace row changed, as the server counts them. */
function changedWorkspaceFields(event: Entry): string[] {
  if (event.action !== 'update' || event.entityId !== event.workspaceId || event.meta?.kind) {
    return [];
  }
  const diff = record(event.diff);
  const before = record(diff?.before);
  const after = record(diff?.after);
  if (!(before && after)) return [];
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return Object.keys(before).filter(
    key => !BOOKKEEPING.has(key) && key in after && !same(before[key], after[key]),
  );
}

/**
 * Whether the API lets this person roll back this entry (#1774), so the button
 * shows only where pressing it works. Mirrors `assertMayRollBack` and
 * `rollbackForWorkspaceRoles` in the backend:
 * - the workspace's owner and admins only;
 * - a change to the workspace itself only its owner;
 * - besides the server's administrator, only a transaction's edit or delete
 *   and a change to how the workspace looks (name, colour, icon, description,
 *   background).
 * Whether the entry is still undoable is the caller's `isUndoable`.
 */
export function canRollBackEntry(event: Entry, { role, serverAdmin }: RollbackAsker): boolean {
  if (role !== 'owner' && role !== 'admin') return false;
  if (event.entityType === 'workspace' && role !== 'owner') return false;
  if (serverAdmin) return true;
  if (event.entityType === 'transaction') {
    return event.action === 'update' || event.action === 'delete';
  }
  if (event.entityType !== 'workspace') return false;
  const fields = changedWorkspaceFields(event);
  return fields.length > 0 && fields.every(field => DISPLAY_FIELDS.has(field));
}
