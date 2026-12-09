import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, In, IsNull, Not, type Repository } from 'typeorm';
import { toEnum } from '../../common/effect/to-enum';
import { appError } from '../../common/errors/app-error';
import { appDefaultCurrency, currencyCodeOrDefault } from '../../common/utils/currency.util';
import { roundToScale } from '../../common/utils/money.util';
import { fileStillNamed, resolveUploadsDir } from '../../common/utils/uploads.util';
import { clockToday } from '../../common/utils/workspace-clock.util';
import { dayInZone, loadWorkspaceTimeZone } from '../../common/utils/workspace-time-zone.util';
import type {
  MetalLot as MetalLotView,
  MetalReceipt as MetalReceiptView,
  MetalSale as MetalSaleView,
  MetalSettingsBody,
  MetalsSummary as MetalsSummaryView,
  MetalTotals as MetalTotalsView,
  SellMetalLotBody,
  UpsertMetalLotBody,
} from '../../contracts';
import { BalanceAccount, BalanceAccountKind } from '../../entities/balance-account.entity';
import {
  InvestmentAssetClass,
  InvestmentHolding,
  InvestmentMetal,
  InvestmentPriceSource,
  MetalWeightUnit,
} from '../../entities/investment-holding.entity';
import { MetalSale } from '../../entities/metal-sale.entity';
import { Receipt } from '../../entities/receipt.entity';
import { Workspace } from '../../entities/workspace.entity';
import { WorkspaceMember } from '../../entities/workspace-member.entity';
import {
  WorkspaceServiceSettings,
  WorkspaceServiceSettingsKey,
} from '../../entities/workspace-service-settings.entity';
import { BalanceService } from '../balance/balance.service';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { convertOrNull } from '../exchange-rates/rate-lookup';
import { InvestmentsService, type PriceRefreshCount } from './investments.service';
import { applyLotEdit, assignQuotedSpot, assignSpot, spotTarget } from './metal-lot-edit';
import { oneYearOn, round8, splitLotForSale } from './metal-sale';
import { metalTotals, realizedOf } from './metal-totals';
import { fineTroyOunces } from './metal-weight.util';

const INVESTMENTS_SECTION_CODE = 'ASSET_INVESTMENTS';
const METALS_ACCOUNT_NAME = 'Precious metals';
/** Where lot photos live, under the uploads directory. */
export const PHOTO_DIRECTORY = 'metal-photos';
/** Germany taxes a private sale only inside a year of holding (§ 23 EStG). */
const HOLDING_PERIOD_JURISDICTIONS = new Set(['DE']);

export type DealerDiscounts = Record<InvestmentMetal, number>;

export type { MetalLotView, MetalReceiptView, MetalSaleView, MetalsSummaryView, MetalTotalsView };

/** What a single pass over the lots needs; the rates are memoised per request. */
interface ViewContext {
  currency: string;
  discounts: DealerDiscounts;
  jurisdiction: string | null;
  rates: Map<string, number | null>;
  /** Receipts the lots point at, read once instead of per lot. */
  receipts: Map<string, MetalReceiptView>;
}

/**
 * Physical gold, silver, platinum and palladium. A lot is an
 * `investment_holdings` row of class `metal` whose price is the spot price of
 * one fine troy ounce, so the balance sheet, net worth and the asset-class
 * split read it through the same code path as a share.
 *
 * Spot prices are not fetched here: the metals have ISO 4217 codes, so
 * `ExchangeRatesService` already quotes `XAU→EUR` through its providers and a
 * workspace's hand-entered rate already overrides them.
 */
@Injectable()
export class MetalsService {
  private readonly logger = new Logger(MetalsService.name);

  constructor(
    @InjectRepository(BalanceAccount)
    private readonly accountRepository: Repository<BalanceAccount>,
    @InjectRepository(InvestmentHolding)
    private readonly holdingRepository: Repository<InvestmentHolding>,
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    @InjectRepository(MetalSale)
    private readonly saleRepository: Repository<MetalSale>,
    @InjectRepository(Receipt)
    private readonly receiptRepository: Repository<Receipt>,
    @InjectRepository(WorkspaceServiceSettings)
    private readonly settingsRepository: Repository<WorkspaceServiceSettings>,
    @InjectRepository(WorkspaceMember)
    private readonly memberRepository: Repository<WorkspaceMember>,
    private readonly balanceService: BalanceService,
    private readonly exchangeRatesService: ExchangeRatesService,
    private readonly investmentsService: InvestmentsService,
  ) {}

  /** Read-only: a workspace that owns no metal gets an empty summary, not an account. */
  async getSummary(workspaceId: string): Promise<MetalsSummaryView> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      relations: { taxJurisdiction: true },
    });
    const currency = this.currencyOf(workspace);
    const context: ViewContext = {
      currency,
      discounts: await this.dealerDiscounts(workspaceId),
      jurisdiction: workspace?.taxJurisdiction?.code ?? null,
      rates: new Map(),
      receipts: await this.loadReceipts(workspaceId),
    };

    const lots = await this.listLots(workspaceId, context);
    const sales = await this.listSales(workspaceId, context);
    const account = await this.accountRepository.findOne({
      where: { workspaceId, accountKind: BalanceAccountKind.METALS },
      select: {
        id: true,
      },
    });

    const { byMetal, value, cost, gain, unpricedLots } = metalTotals(
      lots,
      sales,
      context.discounts,
    );
    return {
      currency,
      value,
      cost,
      gain,
      unpricedLots,
      dealerValue: roundToScale(lots.reduce((sum, lot) => sum + lot.dealerValue, 0)),
      realized: realizedOf(sales),
      insured: roundToScale(lots.reduce((sum, lot) => sum + (lot.insured ?? 0), 0)),
      byMetal,
      lots,
      sales,
      dealerDiscount: context.discounts,
      accountId: account?.id ?? null,
      jurisdiction: context.jurisdiction,
    };
  }

  async addLot(
    userId: string,
    workspaceId: string,
    dto: UpsertMetalLotBody,
  ): Promise<MetalLotView> {
    if (!dto.metal) throw new BadRequestException(appError('METALS_LOT_METAL_REQUIRED'));
    if (!dto.unitWeight || dto.unitWeight <= 0) {
      throw new BadRequestException(appError('METALS_WEIGHT_REQUIRED'));
    }
    const quantity = dto.quantity ?? 1;
    if (quantity <= 0) throw new BadRequestException(appError('METALS_LOT_PIECES_REQUIRED'));

    const account = await this.ensureMetalsAccount(workspaceId, userId);
    const currency = await this.workspaceCurrency(workspaceId);
    const weightUnit = toEnum(MetalWeightUnit, dto.weightUnit) ?? MetalWeightUnit.TROY_OUNCE;
    const priceCurrency = (dto.priceCurrency ?? currency).toUpperCase();
    const holding = this.holdingRepository.create({
      workspaceId,
      accountId: account.id,
      symbol: null,
      name:
        dto.name ??
        defaultLotName(toEnum(InvestmentMetal, dto.metal), quantity, dto.unitWeight, weightUnit),
      assetClass: InvestmentAssetClass.METAL,
      metal: toEnum(InvestmentMetal, dto.metal),
      quantity,
      unitWeight: dto.unitWeight,
      weightUnit,
      purity: dto.purity ?? 1,
      acquiredOn: dto.acquiredOn ? dto.acquiredOn.slice(0, 10) : null,
      costTotal: dto.costTotal ?? null,
      costCurrency:
        dto.costTotal === undefined ? null : (dto.costCurrency ?? currency).toUpperCase(),
      counterparty: dto.counterparty ?? null,
      // Same rule as updateLot: an owner named in the request is a member of this workspace.
      ownerUserId: dto.ownerUserId
        ? await this.requireMemberId(workspaceId, dto.ownerUserId)
        : userId,
      price: dto.price ?? 0,
      priceCurrency,
      priceSource: InvestmentPriceSource.MANUAL,
      pricedAt: dto.price === undefined ? null : new Date(),
    });
    const saved = await this.holdingRepository.save(holding);
    if (dto.price === undefined) {
      await this.applySpot(saved, workspaceId);
      await this.holdingRepository.save(saved);
    }
    await this.investmentsService.writeSnapshot(userId, workspaceId, account.id);
    return this.lotView(saved, await this.context(workspaceId));
  }

  async updateLot(
    userId: string,
    workspaceId: string,
    lotId: string,
    dto: UpsertMetalLotBody,
  ): Promise<MetalLotView> {
    const currency = await this.workspaceCurrency(workspaceId);
    const ownerUserId = dto.ownerUserId
      ? await this.requireMemberId(workspaceId, dto.ownerUserId)
      : null;
    const receiptId = dto.receiptId
      ? await this.requireReceiptId(workspaceId, dto.receiptId)
      : null;
    const spot = await this.spotForEdit(workspaceId, lotId, dto);
    // Under the lot's lock, on the row as it is now: an edit read before a sale
    // committed would otherwise write the sold pieces back (#1131).
    const lot = await this.holdingRepository.manager.transaction(async manager => {
      const lot = await this.requireLot(workspaceId, lotId, manager);
      const needsSpot = applyLotEdit(lot, dto, currency);
      if (dto.ownerUserId !== undefined) {
        lot.ownerUserId = ownerUserId;
        // Sales made before anyone said whose metal it was would otherwise stay
        // unattributed with no way to fix them. Only the unanswered ones follow:
        // a sale that already names an owner keeps the one it was given.
        if (ownerUserId) {
          await manager.update(
            MetalSale,
            { workspaceId, lotId: lot.id, ownerUserId: IsNull() },
            { ownerUserId },
          );
        }
      }
      if (dto.receiptId !== undefined) lot.receiptId = receiptId;
      if (needsSpot) assignQuotedSpot(lot, spot);
      // save() diffs against the locked row, so only the edited columns are written.
      return manager.save(lot);
    });
    await this.snapshotAfterCommit(userId, workspaceId, lot.accountId);
    return this.lotView(lot, await this.context(workspaceId));
  }

  async deleteLot(userId: string, workspaceId: string, lotId: string): Promise<void> {
    const lot = await this.requireLot(workspaceId, lotId);
    const photo = lot.photoFile;
    await this.holdingRepository.remove(lot);
    // The row is gone; its photo would otherwise sit in the uploads directory
    // with nothing left pointing at it.
    await this.deletePhotoFile(photo, null);
    await this.investmentsService.writeSnapshot(userId, workspaceId, lot.accountId);
  }

  /**
   * Sells a lot, whole or in part. The sold pieces take their share of the
   * lot's cost with them, so what stays behind keeps the same cost per ounce
   * and the realized result is recorded once. Selling the last piece removes
   * the lot; the sale survives it. Proceeds of zero are a gift.
   */
  async sellLot(
    userId: string,
    workspaceId: string,
    lotId: string,
    dto: SellMetalLotBody,
  ): Promise<{ sale: MetalSaleView; lot: MetalLotView | null }> {
    const currency = await this.workspaceCurrency(workspaceId);
    // Under a lock on the lot, so two sales at once cannot both pass the
    // quantity check and sell the same pieces twice (#1131).
    const { sale, left, accountId, photo } = await this.holdingRepository.manager.transaction(
      async manager => {
        const lot = await this.requireLot(workspaceId, lotId, manager);
        const split = splitLotForSale(
          lot,
          dto,
          currency,
          await clockToday(this.holdingRepository, workspaceId),
        );
        const saved = await manager.save(MetalSale, manager.create(MetalSale, split.sale));
        if (split.remaining <= 0) {
          await manager.remove(lot);
          return { sale: saved, left: null, accountId: lot.accountId, photo: lot.photoFile };
        }
        lot.quantity = split.remaining;
        lot.costTotal = split.remainingCost;
        const kept = await manager.save(lot);
        return { sale: saved, left: kept, accountId: lot.accountId, photo: null };
      },
    );
    await this.deletePhotoFile(photo, null);
    await this.snapshotAfterCommit(userId, workspaceId, accountId);

    const context = await this.context(workspaceId);
    return {
      sale: await this.saleView(sale, context),
      lot: left ? await this.lotView(left, context) : null,
    };
  }

  /**
   * Re-quotes every lot whose price was not hand-entered and rewrites the
   * accounts' snapshots, quoted or not: the rate alone moves them too (#696).
   * Returns how many lots got a price, of how many were asked for.
   */
  async refreshPrices(userId: string | null, workspaceId: string): Promise<PriceRefreshCount> {
    const lots = await this.holdingRepository.find({
      where: { workspaceId, metal: Not(IsNull()) },
    });
    let updated = 0;
    let asked = 0;
    for (const lot of lots) {
      if (lot.priceSource === InvestmentPriceSource.MANUAL && Number(lot.price) > 0) continue;
      asked += 1;
      if (!(await this.applySpot(lot, workspaceId))) continue;
      await this.holdingRepository.save(lot);
      updated += 1;
    }
    for (const accountId of new Set(lots.map(lot => lot.accountId))) {
      await this.investmentsService.writeSnapshot(userId, workspaceId, accountId);
    }
    return { updated, asked };
  }

  /** What a dealer keeps below spot, per metal. */
  async dealerDiscounts(workspaceId: string): Promise<DealerDiscounts> {
    const row = await this.settingsRepository.findOne({
      where: { workspaceId, key: WorkspaceServiceSettingsKey.METALS },
    });
    const stored = (row?.config?.dealerDiscount ?? {}) as Record<string, unknown>;
    const discounts = {} as DealerDiscounts;
    for (const metal of Object.values(InvestmentMetal)) {
      const value = Number(stored[metal]);
      discounts[metal] = Number.isFinite(value) && value > 0 ? Math.min(value, 90) : 0;
    }
    return discounts;
  }

  async saveSettings(
    userId: string,
    workspaceId: string,
    dto: MetalSettingsBody,
  ): Promise<DealerDiscounts> {
    const current = await this.dealerDiscounts(workspaceId);
    const next = { ...current, ...(dto.dealerDiscount ?? {}) };
    const row =
      (await this.settingsRepository.findOne({
        where: { workspaceId, key: WorkspaceServiceSettingsKey.METALS },
      })) ??
      this.settingsRepository.create({
        workspaceId,
        key: WorkspaceServiceSettingsKey.METALS,
        config: {},
        encryptedSecrets: {},
      });
    row.config = { ...row.config, dealerDiscount: next };
    row.updatedByUserId = userId;
    await this.settingsRepository.save(row);
    return this.dealerDiscounts(workspaceId);
  }

  private async context(workspaceId: string): Promise<ViewContext> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      relations: { taxJurisdiction: true },
    });
    return {
      currency: this.currencyOf(workspace),
      discounts: await this.dealerDiscounts(workspaceId),
      jurisdiction: workspace?.taxJurisdiction?.code ?? null,
      rates: new Map(),
      receipts: await this.loadReceipts(workspaceId),
    };
  }

  private async listLots(workspaceId: string, context: ViewContext): Promise<MetalLotView[]> {
    const lots = await this.holdingRepository.find({
      where: { workspaceId, metal: Not(IsNull()) },
      order: { acquiredOn: 'DESC', createdAt: 'DESC' },
    });
    const views: MetalLotView[] = [];
    for (const lot of lots) {
      views.push(await this.lotView(lot, context));
    }
    return views;
  }

  private async listSales(workspaceId: string, context: ViewContext): Promise<MetalSaleView[]> {
    const sales = await this.saleRepository.find({
      where: { workspaceId },
      order: { soldOn: 'DESC', createdAt: 'DESC' },
    });
    const views: MetalSaleView[] = [];
    for (const sale of sales) {
      views.push(await this.saleView(sale, context));
    }
    return views;
  }

  /** Writes today's spot price onto the lot. False when no quote could be found. */
  private async applySpot(lot: InvestmentHolding, workspaceId: string): Promise<boolean> {
    if (!lot.metal) return false;
    return assignSpot(lot, await this.spotQuote(lot.metal, lot.priceCurrency, workspaceId));
  }

  private spotQuote(metal: string, currency: string, workspaceId: string) {
    return this.exchangeRatesService.getRateQuote(metal, currency, undefined, { workspaceId }); // not money: needs the quote itself (its day and whether it is stale)
  }

  /**
   * The quote an edit to another metal or currency needs, fetched before the
   * lot is locked: the providers can take seconds, and a sale would wait them out.
   */
  private async spotForEdit(workspaceId: string, lotId: string, dto: UpsertMetalLotBody) {
    if (dto.price != null || (dto.metal === undefined && dto.priceCurrency == null)) return null;
    const target = spotTarget(await this.requireLot(workspaceId, lotId), dto);
    if (!target) return null;
    return { ...target, quote: await this.spotQuote(target.metal, target.currency, workspaceId) };
  }

  private async lotView(lot: InvestmentHolding, context: ViewContext): Promise<MetalLotView> {
    const { currency } = context;
    const metal = lot.metal as InvestmentMetal;
    const fineOunces = fineTroyOunces(lot);
    const acquiredOn = lot.acquiredOn ? String(lot.acquiredOn).slice(0, 10) : null;
    const price = Number(lot.price);
    // No rate: the melt value is unknown, not nothing. 0 stays as the placeholder the totals skip.
    const melt = await this.convertOrNull(
      fineOunces * price,
      lot.priceCurrency,
      currency,
      lot.workspaceId,
    );
    const value = roundToScale(melt ?? 0);
    // No rate for the purchase day: the cost is unknown, and the lot counts as
    // unpriced rather than bought for nothing (#655).
    const converted =
      lot.costTotal === null
        ? null
        : await this.convertOrNull(
            Number(lot.costTotal),
            lot.costCurrency ?? currency,
            currency,
            lot.workspaceId,
            acquiredOn,
          );
    const cost = converted === null ? null : roundToScale(converted);
    const discount = context.discounts[metal] ?? 0;
    const premium = await this.premiumAtPurchase(lot, cost, fineOunces, acquiredOn, context);
    const dealerValue = roundToScale(value * (1 - discount / 100));
    return {
      id: lot.id,
      metal,
      name: lot.name,
      quantity: Number(lot.quantity),
      unitWeight: Number(lot.unitWeight ?? 0),
      weightUnit: lot.weightUnit ?? MetalWeightUnit.TROY_OUNCE,
      purity: Number(lot.purity ?? 1),
      fineOunces: round8(fineOunces),
      price,
      priceCurrency: lot.priceCurrency,
      priceSource: lot.priceSource,
      pricedAt: lot.pricedAt?.toISOString() ?? null,
      value,
      noRate: melt === null,
      acquiredOn,
      counterparty: lot.counterparty,
      costTotal: lot.costTotal === null ? null : Number(lot.costTotal),
      costCurrency: lot.costCurrency,
      cost,
      gain: cost === null || melt === null ? null : roundToScale(value - cost),
      costPerOunce: cost !== null && fineOunces > 0 ? roundToScale(cost / fineOunces) : null,
      premium: premium?.amount ?? null,
      premiumPercent: premium?.percent ?? null,
      dealerValue,
      roi:
        melt !== null && cost !== null && cost > 0
          ? roundToScale((dealerValue / cost - 1) * 100)
          : null,
      taxFreeFrom:
        acquiredOn && context.jurisdiction && HOLDING_PERIOD_JURISDICTIONS.has(context.jurisdiction)
          ? oneYearOn(acquiredOn)
          : null,
      photoUrl: lot.photoFile ? `/uploads/${PHOTO_DIRECTORY}/${lot.photoFile}` : null,
      storageLocation: lot.storageLocation,
      insuredValue: lot.insuredValue === null ? null : Number(lot.insuredValue),
      insuredCurrency: lot.insuredCurrency,
      insured:
        lot.insuredValue === null
          ? null
          : await this.convertOrNull(
              Number(lot.insuredValue),
              lot.insuredCurrency ?? currency,
              currency,
              lot.workspaceId,
            ).then(converted => (converted === null ? null : roundToScale(converted))),
      receipt: lot.receiptId ? (context.receipts.get(lot.receiptId) ?? null) : null,
      ownerUserId: lot.ownerUserId,
    };
  }

  /**
   * What the lot cost over its melt value on the day it was bought — the
   * premium a dealer charged. Without a purchase day or a rate for it there is
   * no honest answer, so there is none.
   */
  private async premiumAtPurchase(
    lot: InvestmentHolding,
    cost: number | null,
    fineOunces: number,
    acquiredOn: string | null,
    context: ViewContext,
  ): Promise<{ amount: number; percent: number | null } | null> {
    if (cost === null || !acquiredOn || !lot.metal || fineOunces <= 0) return null;
    const spot = await this.rateOn(
      lot.metal,
      context.currency,
      acquiredOn,
      lot.workspaceId,
      context,
    );
    if (spot === null) return null;
    const melt = fineOunces * spot;
    if (!(melt > 0)) return null;
    return {
      amount: roundToScale(cost - melt),
      percent: roundToScale(((cost - melt) / melt) * 100),
    };
  }

  /** A dated rate, asked for once per metal, currency and day. */
  private async rateOn(
    metal: InvestmentMetal,
    currency: string,
    date: string,
    workspaceId: string,
    context: ViewContext,
  ): Promise<number | null> {
    const key = `${metal}:${currency}:${date}`;
    const cached = context.rates.get(key);
    if (cached !== undefined) return cached;
    // not money: needs the quote itself (its day and whether it is stale)
    const quote = await this.exchangeRatesService.getRateQuote(metal, currency, date, {
      workspaceId,
    });
    const rate = quote && quote.rate > 0 ? quote.rate : null;
    context.rates.set(key, rate);
    return rate;
  }

  private async saleView(sale: MetalSale, context: ViewContext): Promise<MetalSaleView> {
    const { currency } = context;
    const soldOn = String(sale.soldOn).slice(0, 10);
    const acquiredOn = sale.acquiredOn ? String(sale.acquiredOn).slice(0, 10) : null;
    // No rate on the day sold: the proceeds are unknown, never 0 (which would read as a total loss).
    const converted = await this.convertOrNull(
      Number(sale.proceeds),
      sale.proceedsCurrency,
      currency,
      sale.workspaceId,
      soldOn,
    );
    const proceeds = converted === null ? null : roundToScale(converted);
    const costConverted =
      sale.costBasis === null
        ? null
        : await this.convertOrNull(
            Number(sale.costBasis),
            sale.costCurrency ?? currency,
            currency,
            sale.workspaceId,
            acquiredOn ?? soldOn,
          );
    const costBasis = costConverted === null ? null : roundToScale(costConverted);
    // A cost that was entered but cannot be converted is unknown; one never entered is just left out.
    const costNoRate = sale.costBasis !== null && costConverted === null;
    return {
      id: sale.id,
      metal: sale.metal,
      lotName: sale.lotName,
      quantity: Number(sale.quantity),
      fineOunces: Number(sale.fineOunces),
      proceeds,
      proceedsCurrency: sale.proceedsCurrency,
      costBasis,
      ...(costNoRate ? { costNoRate } : {}),
      realized: costBasis === null || proceeds === null ? null : roundToScale(proceeds - costBasis),
      soldOn,
      acquiredOn,
      counterparty: sale.counterparty,
      ownerUserId: sale.ownerUserId,
    };
  }

  /**
   * Attaches an uploaded photo to the lot and removes the one it replaces:
   * an orphaned file in the uploads directory is a leak nobody notices.
   */
  async setPhoto(workspaceId: string, lotId: string, fileName: string): Promise<MetalLotView> {
    const { lot, replaced } = await this.holdingRepository.manager.transaction(async manager => {
      const lot = await this.requireLot(workspaceId, lotId, manager);
      const replaced = lot.photoFile;
      lot.photoFile = fileName;
      return { lot: await manager.save(lot), replaced };
    });
    await this.deletePhotoFile(replaced, fileName);
    return this.lotView(lot, await this.context(workspaceId));
  }

  async removePhoto(workspaceId: string, lotId: string): Promise<MetalLotView> {
    const { lot, removed } = await this.holdingRepository.manager.transaction(async manager => {
      const lot = await this.requireLot(workspaceId, lotId, manager);
      const removed = lot.photoFile;
      lot.photoFile = null;
      return { lot: await manager.save(lot), removed };
    });
    await this.deletePhotoFile(removed, null);
    return this.lotView(lot, await this.context(workspaceId));
  }

  /** Receipts a lot may point at: the workspace's own, newest first. */
  async listReceiptOptions(workspaceId: string, limit = 50): Promise<MetalReceiptView[]> {
    const receipts = await this.receiptRepository.find({
      where: { workspaceId },
      order: { receivedAt: 'DESC' },
      take: Math.min(Math.max(limit, 1), 200),
    });
    const timeZone = await loadWorkspaceTimeZone(this.workspaceRepository, workspaceId);
    return receipts.map(receipt => receiptView(receipt, timeZone));
  }

  private async loadReceipts(workspaceId: string): Promise<Map<string, MetalReceiptView>> {
    const lots = await this.holdingRepository.find({
      where: { workspaceId, metal: Not(IsNull()), receiptId: Not(IsNull()) },
      select: {
        receiptId: true,
      },
    });
    const ids = [...new Set(lots.map(lot => lot.receiptId as string))];
    if (ids.length === 0) return new Map();
    const receipts = await this.receiptRepository.find({ where: { workspaceId, id: In(ids) } });
    const timeZone = await loadWorkspaceTimeZone(this.workspaceRepository, workspaceId);
    return new Map(receipts.map(receipt => [receipt.id, receiptView(receipt, timeZone)]));
  }

  /** A receipt id is only accepted when it belongs to this workspace. */
  private async requireReceiptId(workspaceId: string, receiptId: string): Promise<string> {
    const receipt = await this.receiptRepository.findOne({
      where: { id: receiptId, workspaceId },
      select: {
        id: true,
      },
    });
    if (!receipt) throw new NotFoundException(appError('METALS_RECEIPT_NOT_FOUND'));
    return receipt.id;
  }

  /** An owner is only accepted when they are a member of this workspace. */
  private async requireMemberId(workspaceId: string, userId: string): Promise<string> {
    const member = await this.memberRepository.findOne({
      where: { workspaceId, userId },
      select: {
        id: true,
      },
    });
    if (!member) throw new NotFoundException(appError('METALS_MEMBER_NOT_FOUND'));
    return userId;
  }

  private async deletePhotoFile(fileName: string | null, keep: string | null): Promise<void> {
    if (!fileName || fileName === keep) return;
    if (await fileStillNamed(this.holdingRepository, 'photoFile', fileName)) return;
    // Already gone, or never written: nothing left to clean up.
    await fs
      .unlink(path.join(resolveUploadsDir(), PHOTO_DIRECTORY, path.basename(fileName)))
      .catch(() => undefined);
  }

  /**
   * The workspace's metals account, created on first lot. Public because the
   * import creates the account before its transaction opens: this service
   * writes through its own repositories and must not join that transaction.
   */
  async ensureMetalsAccount(workspaceId: string, userId: string): Promise<BalanceAccount> {
    const existing = await this.accountRepository.findOne({
      where: { workspaceId, accountKind: BalanceAccountKind.METALS },
    });
    if (existing) return existing;

    await this.balanceService.seedDefaultAccounts(workspaceId);
    const section = await this.accountRepository.findOne({
      where: { workspaceId, code: INVESTMENTS_SECTION_CODE },
    });
    if (!section) throw new NotFoundException(appError('INVESTMENTS_SECTION_NOT_FOUND'));
    const created = await this.balanceService.createCustomAccount(userId, workspaceId, {
      name: METALS_ACCOUNT_NAME,
      nameEn: METALS_ACCOUNT_NAME,
      parentId: section.id,
    });
    await this.accountRepository.update(
      { id: created.id, workspaceId },
      { accountKind: BalanceAccountKind.METALS },
    );
    return this.accountRepository.findOneByOrFail({ id: created.id });
  }

  /**
   * The write is committed by now: a failed snapshot must not answer 500 for
   * it, or a retry repeats a sale. The next write to the account rebuilds it.
   */
  private async snapshotAfterCommit(userId: string, workspaceId: string, accountId: string) {
    try {
      await this.investmentsService.writeSnapshot(userId, workspaceId, accountId);
    } catch (error) {
      this.logger.warn(`Metals snapshot of account ${accountId} failed: ${String(error)}`);
    }
  }

  /** With a `manager`, reads the lot locked for the rest of its transaction. */
  private async requireLot(
    workspaceId: string,
    lotId: string,
    manager?: EntityManager,
  ): Promise<InvestmentHolding> {
    const where = { id: lotId, workspaceId, metal: Not(IsNull()) };
    const lot = manager
      ? await manager.findOne(InvestmentHolding, { where, lock: { mode: 'pessimistic_write' } })
      : await this.holdingRepository.findOne({ where });
    if (!lot) throw new NotFoundException(appError('METALS_LOT_NOT_FOUND'));
    return lot;
  }

  private async workspaceCurrency(workspaceId: string): Promise<string> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      select: {
        currency: true,
      },
    });
    return this.currencyOf(workspace);
  }

  private currencyOf(workspace: Workspace | null): string {
    const normalized = currencyCodeOrDefault(workspace?.currency, '');
    return /^[A-Z]{3}$/.test(normalized) ? normalized : appDefaultCurrency();
  }

  /**
   * Converts at the rate of `on`, not of today: what a lot cost in March is a
   * March amount, and a sale made then fetched what it fetched then. Today's
   * rate belongs only to what is worth something today. Null when no rate is known:
   * an amount that cannot be converted is unknown, not zero.
   */
  private async convertOrNull(
    amount: number,
    from: string,
    to: string,
    workspaceId: string,
    on?: string | null,
  ): Promise<number | null> {
    return convertOrNull(this.exchangeRatesService, amount, from, to, workspaceId, on);
  }
}

function receiptView(receipt: Receipt, timeZone: string): MetalReceiptView {
  const parsed = receipt.parsedData ?? {};
  return {
    id: receipt.id,
    vendor: parsed.vendor ?? receipt.subject ?? null,
    // Received at an instant: the day it was on the workspace's clock.
    date: parsed.date ?? (receipt.receivedAt ? dayInZone(receipt.receivedAt, timeZone) : null),
    amount: parsed.amount ?? null,
    currency: parsed.currency ?? null,
  };
}

function defaultLotName(
  metal: InvestmentMetal,
  quantity: number,
  unitWeight: number,
  unit: MetalWeightUnit,
): string {
  return `${quantity} × ${unitWeight} ${unit} ${metal}`;
}
