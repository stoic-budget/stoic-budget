import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { receiptTrashTtlDays } from './receipt-trash-ttl';
import { ReceiptPurgeService } from './services/receipt-purge.service';

const MS_PER_DAY = 1000 * 60 * 60 * 24;

/**
 * Deletes receipts that have been in the trash for the trash's days. Half an
 * hour after the statements' purge (03:00): a scan's photo is named by its
 * statement and its receipt, and whichever goes second removes the file, so
 * either order, or one failing, loses nothing.
 */
@Injectable()
export class ReceiptTrashScheduler {
  private readonly logger = new Logger(ReceiptTrashScheduler.name);

  constructor(private readonly purgeService: ReceiptPurgeService) {}

  @Cron('30 3 * * *')
  async purgeExpiredReceipts(): Promise<void> {
    const cutoff = new Date(Date.now() - receiptTrashTtlDays() * MS_PER_DAY);
    const purged = await this.purgeService.purgeExpired(cutoff);
    if (purged > 0)
      this.logger.log(`Purged ${purged} trashed receipts older than ${cutoff.toISOString()}`);
  }
}
