import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bullmq';
import { RecalcLeaseService } from '../custom-tables/recalc-lease.service';

/**
 * With Redis unreachable `queue.add` never settles; the connect request must not
 * wait for it.
 */
export const ENQUEUE_TIMEOUT_MS = 2000;

/** How long a read of one wallet may hold its lease: a long walk of a key, with room to spare. */
export const FIRST_SYNC_LEASE_TTL_MS = 15 * 60 * 1000;
export const firstSyncLeaseKey = (walletId: string): string => `crypto-first-sync:${walletId}`;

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
    private readonly lease: RecalcLeaseService,
  ) {}

  /**
   * The in-process read, under the wallet's lease, so a job that turns up late and
   * starts while it runs finds the lease held and does nothing.
   */
  syncUnderLease<T>(walletId: string, work: () => Promise<T>): Promise<T | null> {
    return this.lease.run(
      firstSyncLeaseKey(walletId),
      { wait: false, ttlMs: FIRST_SYNC_LEASE_TTL_MS },
      work,
    );
  }

  /** False when Redis refused the job, so the caller can read in-process instead. */
  async enqueue(job: CryptoFirstSyncJob): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    let timedOut = false;
    try {
      const added = this.queue.add('first-sync', job, {
        jobId: `first-sync-${job.walletId}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: true,
        removeOnFail: 100,
      });
      // A late answer after the timeout: the caller has read in-process by now, so
      // take the job back out. One a worker already holds cannot be removed; the
      // lease stops its read.
      added.then(
        late => (timedOut ? late?.remove().catch(() => undefined) : undefined),
        () => undefined,
      );
      await Promise.race([
        added,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            reject(new Error('queue did not answer'));
          }, ENQUEUE_TIMEOUT_MS);
        }),
      ]);
      return true;
    } catch (error) {
      this.logger.warn(
        `First sync of wallet ${job.walletId} not queued: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
