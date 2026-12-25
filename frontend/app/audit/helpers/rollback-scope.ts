import type { AuditEvent } from '@/lib/api/audit';

/** Who is asking, in the open workspace. */
export interface RollbackAsker {
  /** Their role in the open workspace; none inside a past version, which is read-only. */
  role: string | undefined;
  /** The server's administrator keeps the rollbacks only they could make before. */
  serverAdmin: boolean;
  /** Their membership row: a private row is theirs only when it names it. */
  selfMemberId: string | null;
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
/**
 * The columns a rollback writes back at all; the ones beyond how it looks only
 * for the server's administrator. The API never writes the owner, kind, VAT,
 * tax or `settings` back, and a key that is no column (a crypto coin's choice)
 * has nothing to write.
 */
const WRITABLE_FIELDS = new Set([
  ...DISPLAY_FIELDS,
  'currency',
  'ledgerBaseCurrency',
  'isFavorite',
]);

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
 *   background);
 * - a transaction's edit only when it names its fields (a tags-only save, a
 *   goal link or a note does not), and never another member's private row;
 * - a workspace entry, for anyone, only when it changed a column the API
 *   writes back (not the settings alone, a crypto coin's choice, the business
 *   profile, a VAT status or a jurisdiction).
 * Whether the entry is still undoable is the caller's `isUndoable`.
 */
export function canRollBackEntry(
  event: Entry,
  { role, serverAdmin, selfMemberId }: RollbackAsker,
): boolean {
  if (role !== 'owner' && role !== 'admin') return false;
  if (event.entityType === 'transaction') {
    // Another member's private row is not found, as it reads everywhere else.
    const before = record(record(event.diff)?.before);
    if (before?.isPrivate === true && before.ownerMemberId !== selfMemberId) return false;
    // An edit is undone field by field, by the fields it names.
    if (event.action === 'update')
      return Boolean(event.diff) && Array.isArray(event.meta?.updatedFields);
    if (event.action === 'delete') return true;
    return serverAdmin;
  }
  if (event.entityType === 'workspace') {
    // What nobody can roll back first, then who may.
    const fields = changedWorkspaceFields(event);
    if (!fields.some(field => WRITABLE_FIELDS.has(field))) return false;
    if (!(serverAdmin || fields.every(field => DISPLAY_FIELDS.has(field)))) return false;
    return role === 'owner';
  }
  return serverAdmin;
}
