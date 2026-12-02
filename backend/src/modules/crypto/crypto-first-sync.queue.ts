import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bullmq';

export const CRYPTO_FIRST_SYNC_QUEUE = 'crypto-first-sync';

export interface CryptoFirstSyncJob {
  workspaceId: string;
  walletId: string;
}

/**
 * The first read of a freshly connected extended key: up to a few hundred
 * explorer calls, too long to hold the connect request open. One job per wallet
 * (the job id is the wallet), kept in Redis, so a restart does not lose it and a
 * rate-limited run is tried again later.
 */
@Injectable()
export class CryptoFirstSyncQueue {
  private readonly logger = new Logger(CryptoFirstSyncQueue.name);

  constructor(
    @InjectQueue(CRYPTO_FIRST_SYNC_QUEUE)
    private readonly queue: Queue<CryptoFirstSyncJob>,
  ) {}

  /** False when Redis refused the job, so the caller can read in-process instead. */
  async enqueue(job: CryptoFirstSyncJob): Promise<boolean> {
    try {
      await this.queue.add('first-sync', job, {
        jobId: `first-sync-${job.walletId}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: true,
        removeOnFail: 100,
      });
      return true;
    } catch (error) {
      this.logger.warn(
        `First sync of wallet ${job.walletId} not queued: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return false;
    }
  }
}
