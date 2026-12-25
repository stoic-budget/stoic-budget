import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityMetadata, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { appError } from '../../../common/errors/app-error';
import { AuditAction, type AuditEvent } from '../../../entities/audit-event.entity';
import { Workspace } from '../../../entities/workspace.entity';
import type { RollbackResult } from '../interfaces/audit-event.interface';

/**
 * What the workspace looks like: the only fields its owner may roll back
 * (`assertMayRollBack`). A server admin's rollback may write other columns too.
 */
export const WORKSPACE_DISPLAY_FIELDS: ReadonlySet<string> = new Set([
  'name',
  'description',
  'icon',
  'color',
  'backgroundImage',
  'backgroundAttribution',
  'backgroundSourceUrl',
]);

/** Change on every save; never what an entry is about. */
const BOOKKEEPING: ReadonlySet<string> = new Set(['id', 'createdAt', 'updatedAt']);

/**
 * Never written back by a rollback, whoever asks: who owns the workspace and
 * what kind of workspace it is; the VAT status, whose change runs a
 * re-assessment of the rows (Tax settings does it; a plain write would not);
 * and `settings`, one blob that holds the month start, the time zone and the
 * household/business choice (whose switch sets the VAT status), so writing an
 * old copy back would undo later changes to the others.
 */
const NEVER_ROLLED_BACK: ReadonlySet<string> = new Set([
  ...BOOKKEEPING,
  'ownerId',
  'kind',
  'versionId',
  'demoOfUserId',
  'vatStatus',
  'vatStatusHistory',
  'taxJurisdictionId',
  'taxThresholdAlertLevel',
  'taxThresholdAlertWindow',
  'settings',
]);

const VAT_KEYS = ['vatStatus', 'vatStatusHistory'];

type Snapshot = Record<string, unknown>;

const asRecord = (value: unknown): Snapshot | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Snapshot) : null;

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The fields one change to the workspace row changed (before and after differ;
 * a key the after-state does not name is not known to have changed), without
 * the timestamps. Null when the entry is not a change to the row itself: a
 * create or a delete, another record's id, no before or after, or a `meta.kind`
 * (a balance account, the ledger's base currency kept under the workspace).
 */
export function changedWorkspaceFields(
  event: Pick<AuditEvent, 'action' | 'entityId' | 'workspaceId' | 'diff' | 'meta'>,
): { fields: string[]; before: Snapshot; after: Snapshot } | null {
  const kind = asRecord(event.meta)?.kind;
  if (event.action !== AuditAction.UPDATE || event.entityId !== event.workspaceId || kind) {
    return null;
  }
  const diff = Array.isArray(event.diff) ? null : event.diff;
  const before = asRecord(diff?.before);
  const after = asRecord(diff?.after);
  if (!(before && after)) return null;
  const fields = Object.keys(before).filter(
    key => !BOOKKEEPING.has(key) && key in after && !same(before[key], after[key]),
  );
  return { fields, before, after };
}

/**
 * The columns a rollback of this workspace entry would write, whoever asks, or
 * the refusal: nothing it changed can come back here (a create or delete, a
 * record kept under the workspace, the settings alone), or only the VAT status,
 * which Tax settings changes with its re-assessment.
 */
export function writableWorkspaceFields(
  event: Parameters<typeof changedWorkspaceFields>[0],
  metadata: Pick<EntityMetadata, 'findColumnWithPropertyName'>,
): { writable: string[]; before: Snapshot; after: Snapshot } {
  const notHere = () => new BadRequestException(appError('AUDIT_ROLLBACK_NOT_HERE'));
  const changed = changedWorkspaceFields(event);
  if (!changed) throw notHere();
  const { fields, before, after } = changed;
  const writable = fields.filter(
    key => !NEVER_ROLLED_BACK.has(key) && Boolean(metadata.findColumnWithPropertyName(key)),
  );
  if (writable.length === 0) {
    if (fields.some(key => VAT_KEYS.includes(key))) {
      throw new BadRequestException(appError('AUDIT_ROLLBACK_VAT_STATUS'));
    }
    throw notHere();
  }
  return { writable, before, after };
}

/** Every column the entry changed still holds what it left there: nothing changed it since. */
export function holdsWhatItLeft(
  workspace: Workspace | null,
  writable: readonly string[],
  after: Snapshot,
): boolean {
  const row = (workspace ?? {}) as unknown as Snapshot;
  return Boolean(workspace) && writable.every(key => same(row[key], after[key]));
}

/**
 * Undoes one change to the workspace row (#1774), once:
 * - only the columns the entry changed, never those above;
 * - refused when any of them holds something else than the entry left there:
 *   it changed again since, and the later change is rolled back first;
 * - the entry is locked while it is undone and spent afterwards, so a second
 *   rollback cannot write the old value over a later rename.
 */
export async function rollbackWorkspaceEntry(
  event: AuditEvent,
  repository: Repository<Workspace>,
): Promise<RollbackResult> {
  const { writable, before, after } = writableWorkspaceFields(event, repository.metadata);
  const workspaceId = event.workspaceId as string;
  await repository.manager.transaction(async tx => {
    const [held] = (await tx.query(
      'SELECT is_undoable FROM audit_events WHERE id = $1 AND workspace_id = $2 FOR UPDATE',
      [event.id, workspaceId],
    )) as Array<{ is_undoable: boolean }>;
    if (!held?.is_undoable) {
      throw new BadRequestException(appError('AUDIT_EVENT_NOT_UNDOABLE'));
    }
    // Locked, so a rename at the same moment waits and the check below sees it.
    const current = await tx.findOne(Workspace, {
      where: { id: workspaceId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!holdsWhatItLeft(current, writable, after)) {
      throw new ConflictException(appError('AUDIT_ROLLBACK_CHANGED_SINCE'));
    }
    const values = Object.fromEntries(writable.map(key => [key, before[key]]));
    await tx.update(Workspace, { id: workspaceId }, values as QueryDeepPartialEntity<Workspace>);
    await tx.query(
      'UPDATE audit_events SET is_undoable = false WHERE id = $1 AND workspace_id = $2',
      [event.id, workspaceId],
    );
  });
  return { success: true, message: 'Update rolled back' };
}
