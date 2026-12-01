import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, MoreThanOrEqual, type Repository } from 'typeorm';
import { BalanceAccount, BalanceAccountKind } from '../../entities/balance-account.entity';
import { BalanceSnapshot } from '../../entities/balance-snapshot.entity';
import { WorkspaceMember } from '../../entities/workspace-member.entity';
import { BalanceService } from '../balance/balance.service';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { CryptoHoldingsService } from './crypto-holdings.service';

/** The section of the balance sheet the crypto line lives under. */
const INVESTMENTS_SECTION_CODE = 'ASSET_INVESTMENTS';

/**
 * Puts the wallets on the balance sheet.
 *
 * Net worth reads the sheet and nothing else, by design — so crypto becomes part
 * of it the same way an investment account does: one account, one snapshot per
 * day, written after every sync. That also gives the portfolio a history for
 * free, since a snapshot is dated and kept.
 */
@Injectable()
export class CryptoBalanceService {
  private readonly logger = new Logger(CryptoBalanceService.name);

  constructor(
    @InjectRepository(BalanceAccount)
    private readonly accountRepo: Repository<BalanceAccount>,
    @InjectRepository(BalanceSnapshot)
    private readonly snapshotRepo: Repository<BalanceSnapshot>,
    @InjectRepository(WorkspaceMember)
    private readonly memberRepo: Repository<WorkspaceMember>,
    private readonly balanceService: BalanceService,
    private readonly holdingsService: CryptoHoldingsService,
    private readonly exchangeRatesService: ExchangeRatesService,
  ) {}

  /**
   * Deletes a wallet and writes the portfolio without it, so net worth drops at
   * once instead of keeping the last value until something else writes (#694).
   */
  async removeWallet(
    wallets: { delete(id: string): Promise<unknown> },
    walletId: string,
    workspaceId: string,
    userId: string,
  ): Promise<void> {
    await wallets.delete(walletId);
    await this.writePortfolioSnapshot(workspaceId, userId);
  }

  /**
   * Writes today's portfolio value as the crypto account's snapshot. Never throws:
   * a sheet that could not be updated must not fail the sync that did work.
   * Without a person behind it (the daily job) the write is the system's; a
   * member is only needed to open the crypto account the first time.
   */
  async writePortfolioSnapshot(workspaceId: string, userId?: string | null): Promise<void> {
    try {
      const { currency, value } = await this.holdingsService.portfolioValue(workspaceId);
      const actorId = userId ?? (await this.anyMemberId(workspaceId));
      if (!actorId) {
        return;
      }
      const account = await this.ensureAccount(workspaceId, actorId);
      await this.balanceService.updateSnapshot(userId ?? null, workspaceId, {
        accountId: account.id,
        amount: value,
        currency,
      });
    } catch (error) {
      this.logger.warn(`Crypto balance snapshot failed for workspace ${workspaceId}: ${error}`);
    }
  }

  /**
   * What the portfolio was worth, day by day. The points are the snapshots that
   * were actually written — the history starts when the first wallet was connected
   * and is not reconstructed backwards, because past balances are not knowable from
   * today's. A day with no sync simply has no point.
   */
  async getHistory(
    workspaceId: string,
    days: number,
  ): Promise<{
    currency: string;
    series: { date: string; value: number }[];
    missingRates?: string[];
  }> {
    const currency = await this.holdingsService.getWorkspaceCurrency(workspaceId);
    const account = await this.accountRepo.findOne({
      where: { workspaceId, accountKind: BalanceAccountKind.CRYPTO },
    });
    if (!account) {
      return { currency, series: [] };
    }

    const since = new Date();
    since.setDate(since.getDate() - days);
    const snapshots = await this.snapshotRepo.find({
      where: {
        workspaceId,
        accountId: account.id,
        snapshotDate: MoreThanOrEqual(since.toISOString().slice(0, 10)),
      },
      order: { snapshotDate: 'ASC' },
    });

    const missing = new Set<string>();
    const series: { date: string; value: number }[] = [];
    for (const snapshot of snapshots) {
      series.push({
        date: String(snapshot.snapshotDate).slice(0, 10),
        value: await this.inCurrency(snapshot, currency, missing),
      });
    }
    return { currency, series, ...missingRates(missing) };
  }

  /**
   * What the portfolio was worth just before `until` (exclusive, `YYYY-MM-DD`), to the cent:
   * the last snapshot a sync wrote before then, in the workspace currency, or 0
   * when there was none yet.
   */
  async portfolioBefore(
    workspaceId: string,
    until: string,
  ): Promise<{ portfolioValue: number; missingRates?: string[] }> {
    const account = await this.accountRepo.findOne({
      where: { workspaceId, accountKind: BalanceAccountKind.CRYPTO },
    });
    if (!account) {
      return { portfolioValue: 0 };
    }
    const snapshot = await this.snapshotRepo.findOne({
      where: { workspaceId, accountId: account.id, snapshotDate: LessThan(until) },
      order: { snapshotDate: 'DESC' },
    });
    if (!snapshot) {
      return { portfolioValue: 0 };
    }
    const currency = await this.holdingsService.getWorkspaceCurrency(workspaceId);
    const missing = new Set<string>();
    const value = await this.inCurrency(snapshot, currency, missing);
    return { portfolioValue: Math.round(value * 100) / 100, ...missingRates(missing) };
  }

  /**
   * A snapshot in the workspace currency. One written in another (USD, when no
   * rate was known that day) converts at its own day's rate; without any rate
   * it stays at face value and its currency joins `missing` (#787).
   */
  private async inCurrency(
    snapshot: BalanceSnapshot,
    currency: string,
    missing: Set<string>,
  ): Promise<number> {
    const amount = Number(snapshot.amount);
    const from = (snapshot.currency || currency).toUpperCase();
    if (from === currency.toUpperCase() || amount === 0) return amount;
    const rate = await this.exchangeRatesService.getRateOrNull(
      from,
      currency,
      String(snapshot.snapshotDate).slice(0, 10),
      snapshot.workspaceId,
    );
    if (rate !== null) return amount * rate;
    missing.add(from);
    return amount;
  }

  /** The workspace's crypto account, created on first use. */
  private async ensureAccount(workspaceId: string, userId: string): Promise<BalanceAccount> {
    const existing = await this.accountRepo.findOne({
      where: { workspaceId, accountKind: BalanceAccountKind.CRYPTO },
    });
    if (existing) {
      return existing;
    }

    await this.balanceService.seedDefaultAccounts(workspaceId);
    const section = await this.accountRepo.findOne({
      where: { workspaceId, code: INVESTMENTS_SECTION_CODE },
    });
    if (!section) {
      throw new Error('Investments section not found');
    }
    const created = await this.balanceService.createCustomAccount(userId, workspaceId, {
      name: 'Crypto',
      nameEn: 'Crypto',
      parentId: section.id,
    });
    await this.accountRepo.update(
      { id: created.id, workspaceId },
      { accountKind: BalanceAccountKind.CRYPTO },
    );
    return this.accountRepo.findOneByOrFail({ id: created.id });
  }

  /** The cron has no user of its own; the sheet still wants an author. */
  private async anyMemberId(workspaceId: string): Promise<string | null> {
    const member = await this.memberRepo.findOne({
      where: { workspaceId },
      order: { createdAt: 'ASC' },
      select: {
        id: true,
        userId: true,
      },
    });
    return member?.userId ?? null;
  }
}

function missingRates(missing: Set<string>): { missingRates?: string[] } {
  return missing.size > 0 ? { missingRates: [...missing].sort() } : {};
}
