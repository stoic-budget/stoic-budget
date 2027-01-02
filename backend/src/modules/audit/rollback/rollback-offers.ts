import { type EntityManager, In } from 'typeorm';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import { AuditAction, AuditEvent, EntityType } from '../../../entities/audit-event.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { Workspace } from '../../../entities/workspace.entity';
import { WorkspaceRole } from '../../../entities/workspace-member.entity';
import { tagSetKey, touchesTags } from '../../transactions/helpers/tag-set-restore';
import {
  type UndoTrail,
  undoBodyIn,
  undoBodyRefusal,
  undoTrail,
} from '../../transactions/helpers/transaction-undo-update';
import { type Asker, rollbackForWorkspaceRoles } from './rollback-guards';
import { openStatementTrashes } from './undo-statement-trash';
import { holdsWhatItLeft, writableWorkspaceFields } from './workspace-rollback';

type Snapshot = Record<string, unknown>;
const record = (value: unknown): Snapshot | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Snapshot) : null;
const text = (value: unknown): string | null =>
  value === null || value === undefined || value === '' ? null : String(value);

export interface OfferAsker extends Asker {
  /** The workspace row as this request found it: what a rollback of its look compares with. */
  workspace: Workspace | null;
  /** False for a past version or a scoped API key: the rollback route refuses both before it looks. */
  mayWrite: boolean;
}

/**
 * The most trail entries one list request reads, whatever the page holds: a
 * deep page of many rows with long histories would otherwise read them all
 * (200 rows x 1,000 later edits ran a 1 GB heap out of memory).
 */
export const TRAIL_BUDGET = 1000;

/** What the page's entries are checked against, read once per page. */
interface Facts {
  rows: Map<string, Transaction>;
  /** Per row, its newest trail entries down to the oldest asked about, within its share of the budget. */
  trails: Map<string, UndoTrail & { tags: string | null; newestTagTouch: number }>;
  members: Set<string>;
  undoneBefore: Set<string>;
}

const isEdit = (event: AuditEvent) =>
  event.entityType === EntityType.TRANSACTION && event.action === AuditAction.UPDATE;
const isDelete = (event: AuditEvent) =>
  event.entityType === EntityType.TRANSACTION && event.action === AuditAction.DELETE;

/** The entries' rows now, with their tags and the part of their trail a rollback reads. */
async function rowsAndTrails(
  manager: EntityManager,
  workspaceId: string,
  entries: readonly AuditEvent[],
  facts: Facts,
): Promise<void> {
  const ids = [...new Set(entries.map(event => event.entityId))];
  if (ids.length === 0) return;
  const rows = await manager.find(Transaction, { where: { id: In(ids), workspaceId } });
  for (const row of rows) facts.rows.set(row.id, row);
  const edits = entries.filter(event => isEdit(event) && facts.rows.has(event.entityId));
  if (edits.length === 0) return;
  const edited = [...new Set(edits.map(event => event.entityId))];
  // Newest first, as `findEventsByEntity` hands a trail to the rollback; from
  // the oldest entry asked about onwards, and only each row's newest share of
  // TRAIL_BUDGET, so a page reads at most that many entries however long its
  // rows' histories are. An entry older than its row's share is not offered.
  const share = Math.max(1, Math.floor(TRAIL_BUDGET / edited.length));
  const trail = (await manager.query(
    `WITH asked AS (
       SELECT entity_id, min(created_at) AS since FROM audit_events
        WHERE workspace_id = $1 AND entity_type = 'transaction' AND id = ANY($2::uuid[])
        GROUP BY entity_id)
     SELECT t.* FROM asked CROSS JOIN LATERAL (
       SELECT e.id, e.entity_id AS "entityId", e.action, e.diff, e.meta, e.created_at AS "createdAt"
         FROM audit_events e
        WHERE e.entity_type = 'transaction' AND e.entity_id = asked.entity_id
          AND e.workspace_id = $1 AND e.created_at >= asked.since
        ORDER BY e.created_at DESC
        LIMIT $3) t
      ORDER BY t."createdAt" DESC`,
    [workspaceId, edits.map(event => event.id), share],
  )) as AuditEvent[];
  const byRow = new Map<string, AuditEvent[]>(edited.map(id => [id, []]));
  for (const event of trail) byRow.get(event.entityId)?.push(event);
  // The workspace's tags only, as `currentTagIds` counts them.
  const links = (await manager.query(
    `SELECT tt.transaction_id, tt.tag_id FROM transaction_tags tt
       JOIN tags tg ON tg.id = tt.tag_id AND tg.owner_member_id IS NULL
      WHERE tt.transaction_id = ANY($1::uuid[])`,
    [edited],
  )) as Array<{ transaction_id: string; tag_id: string }>;
  const tags = new Map<string, string[]>(edited.map(id => [id, []]));
  for (const link of links) tags.get(link.transaction_id)?.push(link.tag_id);
  for (const id of edited) {
    const events = byRow.get(id) ?? [];
    const row = facts.rows.get(id) as Transaction;
    const key = tagSetKey(tags.get(id) ?? []);
    const built = undoTrail(events, row, key);
    facts.trails.set(id, { ...built, tags: key, newestTagTouch: events.findIndex(touchesTags) });
  }
}

async function factsFor(
  manager: EntityManager,
  workspaceId: string,
  entries: readonly AuditEvent[],
): Promise<Facts> {
  const facts: Facts = {
    rows: new Map(),
    trails: new Map(),
    members: new Set(),
    undoneBefore: new Set(),
  };
  const ofRows = entries.filter(event => event.entityType === EntityType.TRANSACTION);
  await rowsAndTrails(manager, workspaceId, ofRows, facts);
  if (ofRows.some(isEdit)) {
    const members = (await manager.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1',
      [workspaceId],
    )) as Array<{ id: string }>;
    for (const member of members) facts.members.add(member.id);
  }
  const deletes = ofRows.filter(event => isDelete(event) && !facts.rows.has(event.entityId));
  if (deletes.length > 0) {
    // Undone before undo spent its entry: the rollback that undid it names it.
    const undone = (await manager.query(
      `SELECT DISTINCT meta ->> 'rollbackOf' AS id FROM audit_events
        WHERE workspace_id = $1 AND action = 'rollback' AND meta ->> 'rollbackOf' = ANY($2::text[])`,
      [workspaceId, deletes.map(event => event.id)],
    )) as Array<{ id: string }>;
    for (const { id } of undone) facts.undoneBefore.add(id);
  }
  return facts;
}

/** A bulk tags/comment entry comes back only over what it wrote (`rollbackBulkAnnotate`). */
function bulkAnnotateUndoable(event: AuditEvent, row: Transaction, facts: Facts): boolean {
  const diff = record(event.diff);
  const before = record(diff?.before) ?? {};
  const after = record(diff?.after) ?? {};
  if ('comments' in after && text(row.comments) !== text(after.comments)) return false;
  if (!Array.isArray(after.tagIds)) return 'comments' in before;
  const trail = facts.trails.get(row.id);
  const at = trail?.index.get(event.id);
  if (!trail || at === undefined) return false;
  const touchedSince = trail.newestTagTouch !== -1 && trail.newestTagTouch < at;
  return !touchedSince && trail.tags === tagSetKey(after.tagIds as string[]);
}

function transactionOffer(event: AuditEvent, asker: OfferAsker, facts: Facts): boolean {
  const row = facts.rows.get(event.entityId);
  if (event.action === AuditAction.DELETE) {
    // Nothing to put back from, back already, undone before (and deleted again),
    // or another member's private row (not found, as everywhere else).
    const before = record(record(event.diff)?.before);
    if (!before || row || facts.undoneBefore.has(event.id)) return false;
    return !(before.isPrivate === true && before.ownerMemberId !== asker.selfMemberId);
  }
  if (!(row && canReadPrivate(row, asker.selfMemberId))) return false;
  if (event.action !== AuditAction.UPDATE) return asker.serverAdmin;
  if (event.meta?.bulk === 'annotate') return bulkAnnotateUndoable(event, row, facts);
  const trail = facts.trails.get(row.id);
  const body = trail ? undoBodyIn(trail, event.id, row) : null;
  if (!body) return false;
  const isMember = (id: string) => facts.members.has(id);
  return undoBodyRefusal(body, row, asker.selfMemberId, isMember) === null;
}

function workspaceOffer(event: AuditEvent, asker: OfferAsker, manager: EntityManager): boolean {
  if (!(asker.serverAdmin || rollbackForWorkspaceRoles(event))) return false;
  if (asker.role !== WorkspaceRole.OWNER) return false;
  try {
    const { writable, after } = writableWorkspaceFields(
      event,
      manager.connection.getMetadata(Workspace),
    );
    // Renamed again since: the later change is the one to roll back.
    return holdsWhatItLeft(asker.workspace, writable, after);
  } catch {
    return false;
  }
}

/**
 * Whether the asker may roll back each entry now (#1774), worked out by the
 * rules the rollback itself applies, so the page offers the button exactly
 * where pressing it works: the role, a past version or a scoped API key, what
 * kind of entry it is, another member's private row, a delete whose row is back
 * or was undone before, a workspace change made over since, and for a
 * transaction's edit whether it can still be put back whole (`editUndoBody`)
 * by this person. A refusal that names its reason (a filed period, a category
 * deleted since) is left to the rollback's own answer.
 *
 * Bounded per page: only entries that could be offered are looked into, and
 * the page reads at most TRAIL_BUDGET trail entries, each row its newest share.
 * An entry past its row's share is not offered even when its rollback would
 * work (it has that many later changes); the rollback itself still answers.
 */
export async function withRollbackOffers(
  manager: EntityManager,
  events: readonly AuditEvent[],
  asker: OfferAsker,
): Promise<Array<AuditEvent & { canRollBack: boolean }>> {
  const mayAsk =
    asker.mayWrite && (asker.role === WorkspaceRole.OWNER || asker.role === WorkspaceRole.ADMIN);
  const candidates = mayAsk
    ? events.filter(event => event.isUndoable && event.workspaceId === asker.workspaceId)
    : [];
  const facts = await factsFor(manager, asker.workspaceId, candidates);
  const trashes = await openStatementTrashes(manager, asker.workspaceId, candidates);
  const asked = new Set(candidates);
  return events.map(event => {
    let canRollBack = false;
    if (asked.has(event)) {
      if (event.entityType === EntityType.TRANSACTION) {
        canRollBack = transactionOffer(event, asker, facts);
      } else if (event.entityType === EntityType.WORKSPACE) {
        canRollBack = workspaceOffer(event, asker, manager);
      } else {
        // A statement's trash only while the statement is still in that trash.
        const trash =
          event.entityType === EntityType.STATEMENT && event.action === AuditAction.DELETE;
        canRollBack = asker.serverAdmin && (!trash || trashes.has(event.id));
      }
    }
    return Object.assign(event, { canRollBack });
  });
}
