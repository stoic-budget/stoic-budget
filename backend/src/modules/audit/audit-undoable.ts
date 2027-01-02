import { AuditAction, EntityType } from '../../entities/audit-event.entity';
import { RollbackService } from './rollback/rollback.service';

/** Whether an audit entry offers an undo: only where rollback knows the entity. */
export function isUndoable(
  action: AuditAction,
  entityType: EntityType,
  requested?: boolean,
): boolean {
  // An undo button on an event that rollback cannot handle only fails when pressed.
  if (!RollbackService.supports(entityType)) {
    return false;
  }
  // Creating or deleting under the workspace is never its row coming or going back (#1774).
  if (entityType === EntityType.WORKSPACE && action !== AuditAction.UPDATE) {
    return false;
  }
  if (requested !== undefined) {
    return requested;
  }
  if (action === AuditAction.ROLLBACK) {
    return false;
  }
  if (action === AuditAction.UPDATE || action === AuditAction.DELETE) {
    return true;
  }
  if (action === AuditAction.CREATE) {
    return [
      EntityType.TABLE_ROW,
      EntityType.TABLE_CELL,
      EntityType.CUSTOM_TABLE,
      EntityType.CUSTOM_TABLE_COLUMN,
    ].includes(entityType);
  }
  return false;
}
