import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, type Repository } from 'typeorm';
import { STANDARD_WORKSPACE } from '../../common/workspaces/version-workspaces';
import { CryptoWallet, CryptoWalletKind } from '../../entities/crypto-wallet.entity';
import { MANUAL_RATE_SET, type ManualRateSetEvent } from '../exchange-rates/manual-rate.event';
import { CryptoImportService } from './crypto-import.service';
import { CryptoSyncService } from './crypto-sync.service';

/**
 * Books the movements that waited for a rate: when one is entered by hand, and hourly for imported
 * rows, since a provider's rate announces nothing (chain wallets are read again by their sync).
 */
@Injectable()
export class CryptoAwaitingRateListener {
  private readonly logger = new Logger(CryptoAwaitingRateListener.name);

  constructor(
    @InjectRepository(CryptoWallet)
    private readonly wallets: Repository<CryptoWallet>,
    private readonly syncService: CryptoSyncService,
    private readonly importService: CryptoImportService,
  ) {}

  @Cron('35 * * * *')
  async sweep(): Promise<void> {
    const waiting = await this.wallets.find({
      where: {
        kind: CryptoWalletKind.EXCHANGE,
        awaitingRate: Not(IsNull()),
        // A past version keeps what it was copied with.
        workspace: STANDARD_WORKSPACE,
      },
    });
    for (const wallet of waiting) {
      await this.importService.retryAwaiting(wallet).catch(error => this.warn(wallet.id, error));
    }
  }

  private warn(walletId: string, error: unknown): void {
    this.logger.warn(`Could not book what wallet ${walletId} waited with: ${String(error)}`);
  }

  @OnEvent(MANUAL_RATE_SET)
  async retry({ workspaceId }: ManualRateSetEvent): Promise<void> {
    const waiting = await this.wallets.find({
      where: { workspaceId, awaitingRate: Not(IsNull()) },
    });
    for (const wallet of waiting) {
      const warn = (error: unknown) => this.warn(wallet.id, error);
      if (wallet.kind === CryptoWalletKind.EXCHANGE) {
        await this.importService.retryAwaiting(wallet).catch(warn);
      } else {
        // A resync asks the chain explorers: the request that saved the rate does not wait.
        void this.syncService.syncWallet(wallet).catch(warn);
      }
    }
  }
}
