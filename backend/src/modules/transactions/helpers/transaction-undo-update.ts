import type { EntityManager } from 'typeorm';
import { AuditEvent, EntityType } from '../../../entities/audit-event.entity';
import { Transaction } from '../../../entities/transaction.entity';
import {
  asSnapshot,
  changesOf,
  FIELDS,
  kindOf,
  undoableEvents,
} from '../services/transaction-history-changes';
import { currentTagIds, tagSetKey } from './tag-set-restore';

/**
 * Puts back the fields one edit of a row changed, by the rule of the row's
 * History: only while the edit is the latest change of each of its fields and
 * the row still holds what it wrote. Whatever else the row went through since
 * (a split, a corrected amount, a transfer pair, a duplicate flag, an approval)
 * stays as it is. False when the edit cannot be put back this way; a payee or
 * tag change goes back from the row's History, which knows how.
 */
export async function restoreEditedFields(
  manager: EntityManager,
  workspaceId: string,
  event: AuditEvent,
): Promise<boolean> {
  return manager.transaction(async tx => {
    const row = await tx.findOne(Transaction, {
      where: { id: event.entityId, workspaceId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!row) {
      return false;
    }
    // Newest first, as the History reads them.
    const events = await tx
      .getRepository(AuditEvent)
      .createQueryBuilder('event')
      .where('event.entityType = :type AND event.entityId = :id', {
        type: EntityType.TRANSACTION,
        id: row.id,
      })
      .andWhere('event.workspaceId = :workspaceId', { workspaceId })
      .orderBy('event.createdAt', 'DESC')
      .getMany();
    const items = events.map(item => ({
      event: item,
      kind: kindOf(item),
      changes: changesOf(item),
    }));
    const target = items.find(item => item.event.id === event.id);
    const tags = tagSetKey(await currentTagIds(tx, row.id));
    if (!(target && undoableEvents(items, row, tags).has(event.id))) {
      return false;
    }
    const before = asSnapshot(asSnapshot(event.diff)?.before) ?? {};
    const patch: Record<string, unknown> = {};
    for (const change of target.changes) {
      const spec = FIELDS.find(item => item.field === change.field);
      if (!spec?.undo) {
        return false;
      }
      patch[spec.key] = change.field === 'date' ? change.before : (before[spec.key] ?? null);
    }
    await tx.update(Transaction, { id: row.id, workspaceId }, patch);
    return true;
  });
}
