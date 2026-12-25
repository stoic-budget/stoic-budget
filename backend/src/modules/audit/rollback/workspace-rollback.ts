import { BadRequestException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { appError } from '../../../common/errors/app-error';
import { AuditAction, type AuditEvent } from '../../../entities/audit-event.entity';
import type { Workspace } from '../../../entities/workspace.entity';
import type { RollbackResult } from '../interfaces/audit-event.interface';

/**
 * Never written back by a rollback, whoever asks: who owns the workspace and
 * what kind of workspace it is, and the VAT status, whose change runs a
 * re-assessment of the rows (Tax settings does it; a plain write would not).
 */
const NEVER_ROLLED_BACK: ReadonlySet<string> = new Set([
  'id',
  'ownerId',
  'kind',
  'versionId',
  'demoOfUserId',
  'vatStatus',
  'vatStatusHistory',
  'taxJurisdictionId',
  'taxThresholdAlertLevel',
  'taxThresholdAlertWindow',
  'createdAt',
  'updatedAt',
]);

const VAT_KEYS = ['vatStatus', 'vatStatusHistory'];

type Snapshot = Record<string, unknown>;

const asRecord = (value: unknown): Snapshot | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Snapshot) : null;

/**
 * Undoes one change to the workspace row (#1774): only the columns the entry
 * changed (before and after differ), never those above. Entries filed under the
 * workspace that are not its row (a balance account added or removed, a
 * classification, a snapshot, the ledger's base currency) are refused, as are
 * creates and deletes: undoing them here would delete or rewrite the workspace.
 */
export async function rollbackWorkspaceEntry(
  event: AuditEvent,
  repository: Repository<Workspace>,
): Promise<RollbackResult> {
  const notHere = () => new BadRequestException(appError('AUDIT_ROLLBACK_NOT_HERE'));
  // A `meta.kind` names something else kept under the workspace (a balance
  // account, the ledger's base currency): not the workspace's own row.
  const kind = asRecord(event.meta)?.kind;
  if (event.action !== AuditAction.UPDATE || event.entityId !== event.workspaceId || kind) {
    throw notHere();
  }
  const diff = Array.isArray(event.diff) ? null : event.diff;
  const before = asRecord(diff?.before);
  const after = asRecord(diff?.after);
  if (!(before && after)) throw notHere();

  // A key the after-state does not name is not known to have changed: left as it is.
  const changed = Object.keys(before).filter(
    key => key in after && JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
  const writable = changed.filter(
    key =>
      !NEVER_ROLLED_BACK.has(key) && Boolean(repository.metadata.findColumnWithPropertyName(key)),
  );
  if (writable.length === 0) {
    if (changed.some(key => VAT_KEYS.includes(key))) {
      throw new BadRequestException(appError('AUDIT_ROLLBACK_VAT_STATUS'));
    }
    throw notHere();
  }
  const values = Object.fromEntries(writable.map(key => [key, before[key]]));
  await repository.update({ id: event.workspaceId }, values as QueryDeepPartialEntity<Workspace>);
  return { success: true, message: 'Update rolled back' };
}
