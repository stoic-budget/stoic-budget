import { Processor, WorkerHost } from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import type { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { CryptoWallet } from '../../entities/crypto-wallet.entity';
import { CRYPTO_FIRST_SYNC_QUEUE, type CryptoFirstSyncJob } from './crypto-first-sync.queue';
import { CryptoSyncService } from './crypto-sync.service';

@Processor(CRYPTO_FIRST_SYNC_QUEUE, { concurrency: 1 })
export class CryptoFirstSyncProcessor extends WorkerHost {
  constructor(
    @InjectRepository(CryptoWallet)
    private readonly walletRepo: Repository<CryptoWallet>,
    private readonly syncService: CryptoSyncService,
  ) {
    super();
  }

  /**
   * A failure is already written to the wallet (`lastSyncError`) by `syncWallet`;
   * it is rethrown so the queue tries again after its backoff.
   */
  async process(job: Job<CryptoFirstSyncJob>): Promise<void> {
    const wallet = await this.walletRepo.findOne({
      where: { id: job.data.walletId, workspaceId: job.data.workspaceId },
    });
    // Removed while it waited, or already read (the in-process fallback ran when
    // this job was slow to queue): nothing to read.
    if (wallet && !wallet.lastSyncedAt) {
      await this.syncService.syncWallet(wallet);
    }
  }
}
