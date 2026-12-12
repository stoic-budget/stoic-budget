import type { Logger } from '@nestjs/common';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { Repository } from 'typeorm';
import {
  type ImportSession,
  type ImportSessionMetadata,
  ImportSessionStatus,
} from '../../../entities/import-session.entity';
import type { ImportCommittedEvent } from '../../notifications/events/notification-events';

/**
 * What follows a committed import. The rows are in the books by now, so a
 * failure here is logged and never reported as a failed import.
 */
export async function recordCommit(
  deps: {
    sessions: Repository<ImportSession>;
    events: EventEmitter2 | undefined;
    logger: Logger;
    actorName: (userId: string) => Promise<string>;
  },
  session: ImportSession,
  summary: ImportSessionMetadata & { newCount: number; matchedCount: number },
  transactionIds: string[],
): Promise<void> {
  try {
    await deps.sessions.update(
      { id: session.id },
      {
        status: ImportSessionStatus.COMPLETED,
        sessionMetadata: { ...summary },
        completedAt: new Date(),
      },
    );
    if (session.userId) {
      deps.events?.emit('import.committed', {
        workspaceId: session.workspaceId,
        actorId: session.userId,
        actorName: await deps.actorName(session.userId),
        statementId: session.statementId || undefined,
        transactionCount: summary.newCount + summary.matchedCount,
        transactionIds,
        source: 'import_session',
      } satisfies ImportCommittedEvent);
    }
  } catch (error) {
    deps.logger.error(
      `Session ${session.id} committed, but recording it failed`,
      error instanceof Error ? error.stack : String(error),
    );
  }
}
