import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, type Repository } from 'typeorm';
import { CryptoWallet, CryptoWalletKind } from '../../entities/crypto-wallet.entity';
import { MANUAL_RATE_SET, type ManualRateSetEvent } from '../exchange-rates/manual-rate.event';
import { CryptoImportService } from './crypto-import.service';
import { CryptoSyncService } from './crypto-sync.service';

/** A rate entered by hand books the movements that waited for it. */
@Injectable()
export class CryptoAwaitingRateListener {
  private readonly logger = new Logger(CryptoAwaitingRateListener.name);

  constructor(
    @InjectRepository(CryptoWallet)
    private readonly wallets: Repository<CryptoWallet>,
    private readonly syncService: CryptoSyncService,
    private readonly importService: CryptoImportService,
  ) {}

  @OnEvent(MANUAL_RATE_SET)
  async retry({ workspaceId }: ManualRateSetEvent): Promise<void> {
    const waiting = await this.wallets.find({
      where: { workspaceId, awaitingRate: Not(IsNull()) },
    });
    for (const wallet of waiting) {
      const warn = (error: unknown) =>
        this.logger.warn(`Could not book what wallet ${wallet.id} waited with: ${String(error)}`);
      if (wallet.kind === CryptoWalletKind.EXCHANGE) {
        await this.importService.retryAwaiting(wallet).catch(warn);
      } else {
        // A resync asks the chain explorers: the request that saved the rate does not wait.
        void this.syncService.syncWallet(wallet).catch(warn);
      }
    }
  }
}
