import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { ActorType, AuditAction, AuditEvent, Severity } from '../../entities/audit-event.entity';
import { announceRollback, reversedDiff } from './audit-rolled-back.event';
import type { CreateAuditEventDto, RollbackResult } from './interfaces/audit-event.interface';
import type { RollbackService } from './rollback/rollback.service';

/**
 * `AuditService.rollback` for the delete of a transaction row, inside the caller's
 * open transaction: the row comes back and the rollback entry is written on that
 * one connection, so the undo is all or nothing and needs no other pool connection
 * while it is open (parallel callers cannot starve the pool). The caller runs
 * `announce` once it has committed.
 */
export async function rollbackDeleteWithin(
  deps: {
    rollbackService: RollbackService;
    eventEmitter?: EventEmitter2;
    createEvent: (dto: CreateAuditEventDto, manager: EntityManager) => Promise<AuditEvent>;
  },
  manager: EntityManager,
  eventId: string,
  userId: string,
  workspaceId: string,
): Promise<{ result: RollbackResult; announce: () => Promise<void> }> {
  const event = await manager.getRepository(AuditEvent).findOne({ where: { id: eventId } });
  if (!event) throw new NotFoundException(appError('AUDIT_EVENT_NOT_FOUND'));
  if (event.workspaceId && event.workspaceId !== workspaceId) {
    throw new BadRequestException(appError('AUDIT_EVENT_OUT_OF_SCOPE'));
  }
  if (!event.isUndoable) throw new BadRequestException(appError('AUDIT_EVENT_NOT_UNDOABLE'));
  const undone: RollbackResult = await deps.rollbackService.undoTransactionDelete(
    event,
    manager,
    userId,
  );
  if (!undone.success) return { result: undone, announce: async () => {} };
  const entry = await deps.createEvent(
    {
      workspaceId: event.workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: event.entityType,
      entityId: event.entityId,
      action: AuditAction.ROLLBACK,
      diff: reversedDiff(event.diff),
      meta: {
        rollbackOf: event.id,
        originalAction: event.action,
        recordedAsEdit: undone.recordedAsEdit,
      },
      severity: Severity.INFO,
      isUndoable: false,
    },
    manager,
  );
  return {
    result: { success: true, message: undone.message, eventId: entry.id },
    announce: () => announceRollback(deps.eventEmitter, event),
  };
}
