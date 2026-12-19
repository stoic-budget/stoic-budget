import { Logger } from '@nestjs/common';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import type { AuditService } from '../audit/audit.service';

const logger = new Logger('ReportScheduleAudit');

/** What the trail keeps of a schedule: which report, how often, how many recipients (never their addresses). */
export interface ScheduleSummary {
  id: string;
  templateId: string;
  cadence: string;
  isActive: boolean;
  recipients: string[];
}

const summaryOf = ({ id, templateId, cadence, isActive, recipients }: ScheduleSummary) => ({
  id,
  templateId,
  cadence,
  isActive,
  recipientCount: recipients.length,
});

/**
 * A report schedule made, paused, resumed or deleted, in the audit log (#1391). It is an
 * update of the workspace, which holds the settings it belongs to, and is not undoable:
 * a rollback would not bring back a send. Never fails the change.
 */
export async function recordScheduleChange(
  audit: AuditService,
  workspaceId: string,
  userId: string,
  change: 'created' | 'paused' | 'resumed' | 'deleted',
  schedule: ScheduleSummary | undefined,
): Promise<void> {
  try {
    await audit.createEvent({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.WORKSPACE,
      entityId: workspaceId,
      action: AuditAction.UPDATE,
      diff: null,
      meta: { reportSchedule: change, ...(schedule ? summaryOf(schedule) : {}) },
      isUndoable: false,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    logger.warn(`Audit event failed for workspace ${workspaceId} report schedule: ${message}`);
  }
}
