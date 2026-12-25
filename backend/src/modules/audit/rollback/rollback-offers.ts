import { type EntityManager, In } from 'typeorm';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import { AuditAction, AuditEvent, EntityType } from '../../../entities/audit-event.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { Workspace } from '../../../entities/workspace.entity';
import { WorkspaceRole } from '../../../entities/workspace-member.entity';
import { tagSetKey, touchesTags } from '../../transactions/helpers/tag-set-restore';
import { editUndoBody } from '../../transactions/helpers/transaction-undo-update';
import { type Asker, rollbackForWorkspaceRoles } from './rollback-guards';
import { writableWorkspaceFields } from './workspace-rollback';

type Snapshot = Record<string, unknown>;
const record = (value: unknown): Snapshot | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Snapshot) : null;
const text = (value: unknown): string | null =>
  value === null || value === undefined || value === '' ? null : String(value);

/** What the page's transaction entries are checked against: the rows now, their trails, their tags. */
interface RowsNow {
  rows: Map<string, Transaction>;
  trails: Map<string, AuditEvent[]>;
  tags: Map<string, string | null>;
}

async function rowsNow(
  manager: EntityManager,
  workspaceId: string,
  events: readonly AuditEvent[],
): Promise<RowsNow> {
  const ids = [
    ...new Set(
      events.filter(event => event.entityType === EntityType.TRANSACTION).map(e => e.entityId),
    ),
  ];
  const now: RowsNow = { rows: new Map(), trails: new Map(), tags: new Map() };
  if (ids.length === 0) return now;
  const rows = await manager.find(Transaction, { where: { id: In(ids), workspaceId } });
  for (const row of rows) now.rows.set(row.id, row);
  const edited = rows.map(row => row.id);
  if (edited.length === 0) return now;
  // Newest first, as `editUndoBody` reads a trail.
  const trail = await manager.find(AuditEvent, {
    where: { workspaceId, entityType: EntityType.TRANSACTION, entityId: In(edited) },
    order: { createdAt: 'DESC' },
  });
  for (const event of trail) {
    now.trails.set(event.entityId, [...(now.trails.get(event.entityId) ?? []), event]);
  }
  // The workspace's tags only, as `currentTagIds` counts them.
  const links = (await manager.query(
    `SELECT tt.transaction_id, tt.tag_id FROM transaction_tags tt
       JOIN tags tg ON tg.id = tt.tag_id AND tg.owner_member_id IS NULL
      WHERE tt.transaction_id = ANY($1::uuid[])`,
    [edited],
  )) as Array<{ transaction_id: string; tag_id: string }>;
  for (const id of edited) {
    now.tags.set(id, tagSetKey(links.filter(l => l.transaction_id === id).map(l => l.tag_id)));
  }
  return now;
}

/** A bulk tags/comment entry comes back only over what it wrote (`rollbackBulkAnnotate`). */
function bulkAnnotateUndoable(event: AuditEvent, row: Transaction, now: RowsNow): boolean {
  const diff = record(event.diff);
  const before = record(diff?.before) ?? {};
  const after = record(diff?.after) ?? {};
  if ('comments' in after && text(row.comments) !== text(after.comments)) return false;
  if (!Array.isArray(after.tagIds)) return 'comments' in before;
  const trail = now.trails.get(row.id) ?? [];
  const later = trail.slice(
    0,
    trail.findIndex(item => item.id === event.id),
  );
  return !later.some(touchesTags) && now.tags.get(row.id) === tagSetKey(after.tagIds as string[]);
}

function transactionOffer(event: AuditEvent, asker: Asker, now: RowsNow): boolean {
  const row = now.rows.get(event.entityId);
  if (event.action === AuditAction.DELETE) {
    // Nothing to put back from, back already, or another member's private row
    // (not found, as everywhere else).
    const before = record(record(event.diff)?.before);
    if (!before || row) return false;
    return !(before.isPrivate === true && before.ownerMemberId !== asker.selfMemberId);
  }
  if (!(row && canReadPrivate(row, asker.selfMemberId))) return false;
  if (event.action !== AuditAction.UPDATE) return asker.serverAdmin;
  if (event.meta?.bulk === 'annotate') return bulkAnnotateUndoable(event, row, now);
  const trail = now.trails.get(row.id) ?? [];
  return editUndoBody(trail, event.id, row, now.tags.get(row.id) ?? null) !== null;
}

function workspaceOffer(event: AuditEvent, asker: Asker, manager: EntityManager): boolean {
  try {
    writableWorkspaceFields(event, manager.connection.getMetadata(Workspace));
  } catch {
    return false;
  }
  return (
    (asker.serverAdmin || rollbackForWorkspaceRoles(event)) && asker.role === WorkspaceRole.OWNER
  );
}

/**
 * Whether the asker may roll back each entry now (#1774), worked out by the
 * rules the rollback itself applies, so the page offers the button exactly
 * where pressing it works: the role, what kind of entry it is, another
 * member's private row, a delete whose row is back, and for a transaction's
 * edit whether it can still be put back whole (`editUndoBody`). A refusal that
 * names its reason (a filed period, a category deleted since) is left to the
 * rollback's own answer.
 */
export async function withRollbackOffers(
  manager: EntityManager,
  events: readonly AuditEvent[],
  asker: Asker,
): Promise<Array<AuditEvent & { canRollBack: boolean }>> {
  const mayAsk = asker.role === WorkspaceRole.OWNER || asker.role === WorkspaceRole.ADMIN;
  const now = mayAsk ? await rowsNow(manager, asker.workspaceId, events) : null;
  return events.map(event => {
    let canRollBack = false;
    if (now && event.isUndoable && event.workspaceId === asker.workspaceId) {
      if (event.entityType === EntityType.TRANSACTION) {
        canRollBack = transactionOffer(event, asker, now);
      } else if (event.entityType === EntityType.WORKSPACE) {
        canRollBack = workspaceOffer(event, asker, manager);
      } else {
        canRollBack = asker.serverAdmin;
      }
    }
    return Object.assign(event, { canRollBack });
  });
}
