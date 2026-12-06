import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, type Repository } from 'typeorm';
import { toEnum } from '../../common/effect/to-enum';
import { appError } from '../../common/errors/app-error';
import { roundToScale } from '../../common/utils/money.util';
import { notInVersionWorkspace } from '../../common/workspaces/version-workspaces';
import type {
  CreateInvestmentAccountBody,
  InvestmentHolding as HoldingView,
  InvestmentAccount as InvestmentAccountView,
  PriceHealth,
  UpsertHoldingBody,
} from '../../contracts';
import { BalanceAccount, BalanceAccountKind } from '../../entities/balance-account.entity';
import {
  InvestmentAssetClass,
  InvestmentHolding,
  InvestmentPriceSource,
} from '../../entities/investment-holding.entity';
import { InvestmentTrade } from '../../entities/investment-trade.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Workspace } from '../../entities/workspace.entity';
import { BalanceService } from '../balance/balance.service';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { saveHolding, setAssetClass } from './holding-classification';
import { movedAccounts, priceHealthOf, workspaceCurrencyOf } from './holding-queries';
import { holdingValueIn, holdingView } from './holding-value';
import { InvestmentFlowsService } from './investment-flows.service';
import { SecurityPricesService } from './security-prices.service';
import { normalizeStockSymbol, StockPriceService } from './stock-price.service';
import { tradedHoldingIds } from './traded-holdings';

const INVESTMENTS_SECTION_CODE = 'ASSET_INVESTMENTS';

export type { HoldingView, InvestmentAccountView };

/** A price refresh: how many got a price, of how many were asked for. */
export type PriceRefreshCount = { updated: number; asked: number };

/**
 * Investment and retirement accounts: sub-accounts of the balance sheet's
 * "Investments" section with holdings behind them. Every change writes the
 * account's value as today's balance snapshot, so the sheet and net worth
 * read the same number this service computed.
 */
@Injectable()
export class InvestmentsService {
  private readonly logger = new Logger(InvestmentsService.name);

  constructor(
    @InjectRepository(BalanceAccount)
    private readonly accountRepository: Repository<BalanceAccount>,
    @InjectRepository(InvestmentHolding)
    private readonly holdingRepository: Repository<InvestmentHolding>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    private readonly balanceService: BalanceService,
    private readonly exchangeRatesService: ExchangeRatesService,
    private readonly stockPriceService: StockPriceService,
    private readonly flowsService: InvestmentFlowsService,
    // Last and optional so a test that builds the service by hand needs no trades.
    @InjectRepository(InvestmentTrade)
    private readonly tradeRepository?: Repository<InvestmentTrade>,
    private readonly securityPrices?: SecurityPricesService,
  ) {}

  async listAccounts(workspaceId: string): Promise<InvestmentAccountView[]> {
    await this.balanceService.seedDefaultAccounts(workspaceId);
    const currency = await this.workspaceCurrency(workspaceId);
    const accounts = await this.accountRepository.find({
      where: {
        workspaceId,
        accountKind: In([BalanceAccountKind.INVESTMENT, BalanceAccountKind.RETIREMENT]),
      },
      order: { position: 'ASC', createdAt: 'ASC' },
    });
    if (accounts.length === 0) return [];
    const holdings = await this.holdingRepository.find({
      where: { workspaceId, accountId: In(accounts.map(account => account.id)) },
      order: { createdAt: 'ASC' },
    });
    const traded = await tradedHoldingIds(this.tradeRepository, workspaceId);
    const health = await priceHealthOf(this.securityPrices, workspaceId, holdings);
    const { flows } = await this.flowsService.valueFlows(
      workspaceId,
      await this.flowsService.loadFlows(
        workspaceId,
        accounts.map(account => account.id),
      ),
      currency,
    );
    const views: InvestmentAccountView[] = [];
    for (const account of accounts) {
      const rows: HoldingView[] = [];
      for (const holding of holdings.filter(item => item.accountId === account.id)) {
        rows.push(await this.view(holding, currency, traded.has(holding.id), health));
      }
      const value = roundToScale(rows.reduce((sum, row) => sum + row.value, 0));
      const totals = { contribution: 0, withdrawal: 0, income: 0 };
      for (const flow of flows) {
        if (flow.accountId === account.id) {
          totals[flow.kind] += flow.value;
        }
      }
      const netInvested = totals.contribution - totals.withdrawal;
      views.push({
        id: account.id,
        name: account.name,
        // The query above reads only these two kinds.
        kind: account.accountKind as BalanceAccountKind.INVESTMENT | BalanceAccountKind.RETIREMENT,
        currency,
        value,
        contributed: roundToScale(totals.contribution),
        withdrawn: roundToScale(totals.withdrawal),
        income: roundToScale(totals.income),
        netInvested: roundToScale(netInvested),
        // Flows are the account's, not a holding's: with a holding left out of `value`, a gain would read as a loss.
        gain: rows.some(row => row.noRate)
          ? null
          : roundToScale(value - netInvested + totals.income),
        holdings: rows,
      });
    }
    return views;
  }

  async createAccount(
    userId: string,
    workspaceId: string,
    dto: CreateInvestmentAccountBody,
  ): Promise<InvestmentAccountView> {
    await this.balanceService.seedDefaultAccounts(workspaceId);
    const section = await this.accountRepository.findOne({
      where: { workspaceId, code: INVESTMENTS_SECTION_CODE },
    });
    if (!section) throw new NotFoundException(appError('INVESTMENTS_SECTION_NOT_FOUND'));
    const created = await this.balanceService.createCustomAccount(userId, workspaceId, {
      name: dto.name,
      parentId: section.id,
    });
    await this.accountRepository.update(
      { id: created.id, workspaceId },
      { accountKind: toEnum(BalanceAccountKind, dto.kind) ?? BalanceAccountKind.INVESTMENT },
    );
    const view = (await this.listAccounts(workspaceId)).find(account => account.id === created.id);
    if (!view) throw new NotFoundException(appError('INVESTMENTS_ACCOUNT_NOT_FOUND'));
    return view;
  }

  async deleteAccount(userId: string, workspaceId: string, accountId: string): Promise<void> {
    await this.requireAccount(workspaceId, accountId);
    await this.holdingRepository.delete({ workspaceId, accountId });
    await this.transactionRepository.update(
      { workspaceId, investmentAccountId: accountId },
      {
        investmentAccountId: null,
        transferPairId: null,
        transferPairSource: null,
        transferPairKind: null,
      },
    );
    await this.balanceService.deleteCustomAccount(userId, workspaceId, accountId);
  }

  async addHolding(
    userId: string,
    workspaceId: string,
    accountId: string,
    dto: UpsertHoldingBody,
  ): Promise<HoldingView> {
    await this.requireAccount(workspaceId, accountId);
    if (!(dto.name || dto.symbol)) {
      throw new BadRequestException(appError('INVESTMENTS_HOLDING_NAME_REQUIRED'));
    }
    const symbol = dto.symbol ? normalizeStockSymbol(dto.symbol) : null;
    const holding = this.holdingRepository.create({
      workspaceId,
      accountId,
      symbol,
      name: dto.name ?? symbol ?? '',
      assetClass: toEnum(InvestmentAssetClass, dto.assetClass) ?? InvestmentAssetClass.OTHER,
      quantity: dto.quantity ?? 0,
      price: dto.price ?? 0,
      priceCurrency: (dto.priceCurrency ?? 'USD').toUpperCase(),
      priceSource: InvestmentPriceSource.MANUAL,
      pricedAt: dto.price !== undefined ? new Date() : null,
    });
    const saved = await this.holdingRepository.save(holding);
    if (saved.symbol && dto.price === undefined) {
      await this.refreshPrices(userId, workspaceId, [saved.id]);
    }
    await this.writeSnapshot(userId, workspaceId, accountId);
    const stored = await this.requireHolding(workspaceId, saved.id);
    const health = await priceHealthOf(this.securityPrices, workspaceId, [stored]);
    return this.view(stored, await this.workspaceCurrency(workspaceId), false, health);
  }

  async updateHolding(
    userId: string,
    workspaceId: string,
    holdingId: string,
    dto: UpsertHoldingBody,
  ): Promise<HoldingView> {
    const holding = await this.requireHolding(workspaceId, holdingId);
    const hasTrades =
      (await tradedHoldingIds(this.tradeRepository, workspaceId, holdingId)).size > 0;
    // Trades say how much is held; a typed number would be undone by the next one.
    if (dto.quantity != null && hasTrades) {
      throw new BadRequestException(appError('INVESTMENTS_QUANTITY_FROM_TRADES'));
    }
    if (dto.symbol !== undefined) {
      holding.symbol = dto.symbol ? normalizeStockSymbol(dto.symbol) : null;
    }
    if (dto.name != null) holding.name = dto.name;
    // A breakdown belongs to a fund: another class drops it.
    if (dto.assetClass != null)
      setAssetClass(holding, toEnum(InvestmentAssetClass, dto.assetClass));
    if (dto.quantity != null) holding.quantity = dto.quantity;
    if (dto.price != null) {
      holding.price = dto.price;
      holding.priceSource = InvestmentPriceSource.MANUAL;
      holding.pricedAt = new Date();
    }
    if (dto.priceCurrency != null) holding.priceCurrency = dto.priceCurrency.toUpperCase();
    await saveHolding(this.holdingRepository, holding, dto.assetClass != null);
    await this.writeSnapshot(userId, workspaceId, holding.accountId);
    const health = await priceHealthOf(this.securityPrices, workspaceId, [holding]);
    return this.view(holding, await this.workspaceCurrency(workspaceId), hasTrades, health);
  }

  async deleteHolding(userId: string, workspaceId: string, holdingId: string): Promise<void> {
    const holding = await this.requireHolding(workspaceId, holdingId);
    await this.holdingRepository.remove(holding);
    await this.writeSnapshot(userId, workspaceId, holding.accountId);
  }

  /**
   * Workspaces with holdings to revalue daily: a quote to fetch, or a price in
   * another currency whose rate moves (#696). Metal lots have their own job.
   */
  async workspacesWithHoldings(): Promise<string[]> {
    const rows = await this.holdingRepository
      .createQueryBuilder('holding')
      .select('DISTINCT holding.workspaceId', 'workspaceId')
      .where('holding.metal IS NULL')
      // A past version is a frozen copy: repricing it would rewrite its history.
      .andWhere(notInVersionWorkspace('holding.workspaceId'))
      .getRawMany<{ workspaceId: string }>();
    return rows.map(row => row.workspaceId);
  }

  /**
   * Fetches a price for every holding with a symbol (stocks and funds from
   * Yahoo Finance) and rewrites the snapshot of every account whose value can have
   * moved, priced or not: the exchange rate alone moves it too (#696). Returns
   * how many holdings got a price, of how many were asked for. Coins are not here:
   * they live in `crypto_wallets`.
   */
  async refreshPrices(
    userId: string | null,
    workspaceId: string,
    onlyIds?: string[],
  ): Promise<PriceRefreshCount> {
    // Metal lots and their account belong to the metal job, which runs at the same hour.
    const holdings = await this.holdingRepository.find({
      where: { workspaceId, metal: IsNull(), ...(onlyIds ? { id: In(onlyIds) } : {}) },
    });
    const priced = holdings.filter(holding => holding.symbol);
    const stocks = await this.stockPriceService.getPrices(
      priced.map(holding => holding.symbol as string),
    );

    const quoted = new Set<string>();
    for (const holding of priced) {
      const quote = stocks.get(normalizeStockSymbol(holding.symbol as string));
      if (!quote) continue;
      holding.price = quote.price;
      holding.priceCurrency = quote.currency;
      holding.priceSource = InvestmentPriceSource.AUTO;
      holding.pricedAt = new Date();
      await this.holdingRepository.save(holding);
      quoted.add(holding.id);
    }
    for (const id of movedAccounts(holdings, quoted, await this.workspaceCurrency(workspaceId))) {
      await this.writeSnapshot(userId, workspaceId, id);
    }
    return { updated: quoted.size, asked: priced.length };
  }

  /** Holdings grouped by asset class, valued in the workspace currency; for net worth. */
  async valueByAssetClass(
    workspaceId: string,
    excludedAccountIds: Set<string> = new Set(),
  ): Promise<Map<InvestmentAssetClass, number>> {
    const currency = await this.workspaceCurrency(workspaceId);
    const holdings = await this.holdingRepository.find({ where: { workspaceId } });
    const totals = new Map<InvestmentAssetClass, number>();
    for (const holding of holdings) {
      // An account the page is not showing takes its holdings with it.
      if (excludedAccountIds.has(holding.accountId)) {
        continue;
      }
      const { value } = await this.view(holding, currency);
      totals.set(holding.assetClass, (totals.get(holding.assetClass) ?? 0) + value);
    }
    return totals;
  }

  private view(
    holding: InvestmentHolding,
    currency: string,
    hasTrades = false,
    health?: Map<string, PriceHealth>,
  ) {
    const own = holding.symbol ? health?.get(holding.symbol) : undefined;
    return holdingView(holding, currency, this.exchangeRatesService, hasTrades, own ?? null);
  }

  /**
   * The account's value today, written where the balance sheet and net worth
   * read it. Public because the metals service keeps its own account the same way.
   */
  async writeSnapshot(
    userId: string | null,
    workspaceId: string,
    accountId: string,
  ): Promise<void> {
    const currency = await this.workspaceCurrency(workspaceId);
    const holdings = await this.holdingRepository.find({ where: { workspaceId, accountId } });
    let total = 0;
    for (const holding of holdings) {
      const value = await holdingValueIn(holding, currency, this.exchangeRatesService);
      // A value we cannot state is not a zero: written down, it would read as
      // the money having gone. The account keeps its last known value.
      if (value === null) {
        this.logger.warn(`No rate for account ${accountId}: keeping its last snapshot`);
        return;
      }
      total += roundToScale(value);
    }
    await this.balanceService.updateSnapshot(userId, workspaceId, {
      accountId,
      amount: roundToScale(total),
      currency,
    });
  }

  private async requireAccount(workspaceId: string, accountId: string): Promise<BalanceAccount> {
    const account = await this.accountRepository.findOne({ where: { id: accountId, workspaceId } });
    if (!account?.accountKind) {
      throw new NotFoundException(appError('INVESTMENTS_ACCOUNT_NOT_FOUND'));
    }
    return account;
  }

  private async requireHolding(workspaceId: string, holdingId: string): Promise<InvestmentHolding> {
    const holding = await this.holdingRepository.findOne({ where: { id: holdingId, workspaceId } });
    if (!holding) throw new NotFoundException(appError('INVESTMENTS_HOLDING_NOT_FOUND'));
    return holding;
  }

  /** Public for the metals service, which prices lots in the same currency. */
  workspaceCurrency(workspaceId: string): Promise<string> {
    return workspaceCurrencyOf(this.workspaceRepository, workspaceId);
  }
}
