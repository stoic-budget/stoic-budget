import { Injectable } from '@nestjs/common';
import type { CryptoCoinChoice } from '../../contracts';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import { AuditService } from '../audit/audit.service';
import { CryptoBalanceService } from './crypto-balance.service';
import { CryptoCoinsService } from './crypto-coins.service';
import { CryptoImportService } from './crypto-import.service';

/**
 * The user says which coin a ticker is. The choice is the workspace's own (audited
 * as a change to the workspace), and the rows that waited for it are booked at once,
 * so the portfolio counts the coin before the page reloads.
 */
@Injectable()
export class CryptoCoinChoiceService {
  constructor(
    private readonly coins: CryptoCoinsService,
    private readonly importService: CryptoImportService,
    private readonly balanceService: CryptoBalanceService,
    private readonly auditService: AuditService,
  ) {}

  async choose(
    workspaceId: string,
    userId: string,
    ticker: string,
    coingeckoId: string,
  ): Promise<CryptoCoinChoice> {
    const { coin, before } = await this.coins.choose(workspaceId, ticker, coingeckoId);
    if (before?.coingeckoId !== coin.coingeckoId) {
      const side = (chosen: { coingeckoId: string; name: string } | null) => ({
        cryptoCoin: chosen
          ? { ticker: coin.ticker, coingeckoId: chosen.coingeckoId, name: chosen.name }
          : null,
      });
      await this.auditService.createEvent({
        workspaceId,
        actorType: ActorType.USER,
        actorId: userId,
        entityType: EntityType.WORKSPACE,
        entityId: workspaceId,
        action: AuditAction.UPDATE,
        diff: { before: side(before), after: side(coin) },
      });
    }
    const booked = await this.importService.retryWorkspace(workspaceId);
    await this.balanceService.writePortfolioSnapshot(workspaceId, userId);
    return { ticker: coin.ticker, coingeckoId: coin.coingeckoId, name: coin.name, booked };
  }
}
