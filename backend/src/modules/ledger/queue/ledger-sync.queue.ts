import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bullmq';

export const LEDGER_SYNC_QUEUE = 'ledger-sync';

export interface LedgerSyncJob {
  workspaceId: string;
}

/**
 * One job per workspace drains all of its dirty transactions. The job id is
 * the workspace, so nudges that arrive while one is waiting or running
 * coalesce into it instead of piling up.
 */
@Injectable()
export class LedgerSyncQueue {
  private readonly logger = new Logger(LedgerSyncQueue.name);

  constructor(
    @InjectQueue(LEDGER_SYNC_QUEUE)
    private readonly queue: Queue<LedgerSyncJob>,
  ) {}

  async enqueue(workspaceId: string): Promise<void> {
    const jobId = `sync-${workspaceId}`;
    try {
      // A job that failed three times stays in Redis under this id (removeOnFail),
      // and BullMQ ignores an add with an id it already holds: the workspace's
      // ledger would never sync again. Same rule as the statement parsing queue.
      const state = await this.queue.getJobState(jobId);
      if (state === 'failed' || state === 'completed') {
        await this.queue.remove(jobId);
      }
      await this.queue.add(
        'sync',
        { workspaceId },
        {
          jobId,
          attempts: 3,
          backoff: { type: 'exponential', delay: 30_000 },
          removeOnComplete: true,
          removeOnFail: 100,
        },
      );
    } catch (error) {
      // Nothing is lost: the rows stay dirty and the sweep re-enqueues them.
      this.logger.error(
        `Failed to enqueue ledger sync for ${workspaceId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
