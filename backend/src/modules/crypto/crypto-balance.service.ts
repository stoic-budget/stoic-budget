import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, MoreThanOrEqual, type Repository } from 'typeorm';
import { roundToScale } from '../../common/utils/money.util';
import { todayInZone } from '../../common/utils/workspace-time-zone.util';
import { addDays } from '../../contracts/money/day';
import { BalanceAccount, BalanceAccountKind } from '../../entities/balance-account.entity';
import { BalanceSnapshot } from '../../entities/balance-snapshot.entity';
import { CryptoWallet } from '../../entities/crypto-wallet.entity';
import { Transaction } from '../../entities/transaction.entity';
import { WorkspaceMember } from '../../entities/workspace-member.entity';
import { BalanceService } from '../balance/balance.service';
import { CurrencyConverter } from '../exchange-rates/currency-converter';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { deletePromotingCopies } from '../transactions/helpers/promote-copies';
import { sendBackBeforeDirectDelete } from '../transactions/helpers/rows-deleted-directly';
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
   * Its rows go with it: a receipt approved onto one
   * goes back to Review first, in the same transaction (#1884).
   */
  async removeWallet(walletId: string, workspaceId: string, userId: string): Promise<void> {
    await this.accountRepo.manager.transaction(async manager => {
      const rows = await manager.find(Transaction, {
        select: { id: true },
        where: { workspaceId, cryptoWalletId: walletId },
      });
      const going = await sendBackBeforeDirectDelete(
        manager,
        workspaceId,
        rows.map(row => row.id),
      );
      await deletePromotingCopies(manager.getRepository(Transaction), workspaceId, going);
      await manager.delete(CryptoWallet, { id: walletId, workspaceId });
    });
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
      if (value === null) return;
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
    series: { date: string; value: number | null }[];
    missingRates?: string[];
  }> {
    const currency = await this.holdingsService.getWorkspaceCurrency(workspaceId);
    const account = await this.accountRepo.findOne({
      where: { workspaceId, accountKind: BalanceAccountKind.CRYPTO },
    });
    if (!account) {
      return { currency, series: [] };
    }

    const timeZone = await this.holdingsService.getWorkspaceTimeZone(workspaceId);
    const since = addDays(todayInZone(timeZone), -days);
    const snapshots = await this.snapshotRepo.find({
      where: {
        workspaceId,
        accountId: account.id,
        snapshotDate: MoreThanOrEqual(since),
      },
      order: { snapshotDate: 'ASC' },
    });

    const { values, missing } = await this.inCurrency(snapshots, currency, workspaceId);
    const series = snapshots.map((snapshot, index) => ({
      date: dayOf(snapshot),
      value: values[index],
    }));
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
  ): Promise<{ portfolioValue: number | null; missingRates?: string[] }> {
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
    const { values, missing } = await this.inCurrency([snapshot], currency, workspaceId);
    return {
      portfolioValue: values[0] === null ? null : roundToScale(values[0]),
      ...missingRates(missing),
    };
  }

  /**
   * Snapshots in the workspace currency. One written in another (USD, when no
   * rate was known that day) converts at its own day's rate, from one rate
   * curve per currency rather than a lookup per snapshot; without a rate it
   * is null and its currency joins `missing` (#787).
   */
  private async inCurrency(
    snapshots: BalanceSnapshot[],
    currency: string,
    workspaceId: string,
  ): Promise<{ values: Array<number | null>; missing: Set<string> }> {
    const target = currency.toUpperCase();
    const codeOf = (snapshot: BalanceSnapshot) => (snapshot.currency || target).toUpperCase();
    const others = snapshots.filter(snapshot => codeOf(snapshot) !== target);
    const converter = others.length
      ? await CurrencyConverter.loadRange(
          this.exchangeRatesService,
          target,
          others.map(codeOf),
          [...new Set(others.map(dayOf))].sort(),
          workspaceId,
        )
      : null;
    const missing = new Set<string>();
    const values = snapshots.map(snapshot => {
      const amount = Number(snapshot.amount);
      const from = codeOf(snapshot);
      if (!converter || from === target || amount === 0) return amount;
      const rate = converter.convert(1, from, dayOf(snapshot));
      if (rate !== 0) return amount * rate;
      missing.add(from);
      return null;
    });
    return { values, missing };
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

const dayOf = (snapshot: BalanceSnapshot): string => String(snapshot.snapshotDate).slice(0, 10);

function missingRates(missing: Set<string>): { missingRates?: string[] } {
  return missing.size > 0 ? { missingRates: [...missing].sort() } : {};
}
