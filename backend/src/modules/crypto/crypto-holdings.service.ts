import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { onlyCounted } from '../../common/utils/counted-transactions.util';
import { currencyCodeOrDefault } from '../../common/utils/currency.util';
import { roundToScale } from '../../common/utils/money.util';
import { loadWorkspaceTimeZone, todayInZone } from '../../common/utils/workspace-time-zone.util';
import type { CryptoGains, CryptoGainsByOwner } from '../../contracts';
import { CryptoWallet, CryptoWalletKind } from '../../entities/crypto-wallet.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Workspace } from '../../entities/workspace.entity';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../exchange-rates/rate-lookup';
import { COINGECKO_IDS } from './crypto.constants';
import { awaitingCoinRows } from './crypto-awaiting-coin';
import { awaitingGains, awaitingNotes, gainTotals, rowsOfOwner } from './crypto-awaiting-gains';
import { withoutAwaitingBasis } from './crypto-awaiting-rate';
import { closedGains } from './crypto-closed-gains';
import { CryptoCoinsService } from './crypto-coins.service';
import type { CryptoHolding, CryptoHoldingsResult } from './crypto-holding.types';
import { holdingGain, roundPrice } from './crypto-holding-gain';
import { type LotWallet, lotEventsFromRows } from './crypto-lot-events';
import {
  type AssetBasis,
  computeBasisWithDisposals,
  type Disposal,
  disposalsByOwner,
  type LotEvent,
} from './crypto-lots';
import { CryptoPriceService } from './crypto-price.service';
import { addDecimals } from './crypto-transfer.mapper';

/** A chain wallet's balances count only for built-in coins, matched by contract by the sync. */
export function countedBalances(wallet: Pick<CryptoWallet, 'kind' | 'balances'>) {
  const balances = wallet.balances ?? [];
  return wallet.kind === CryptoWalletKind.ONCHAIN
    ? balances.filter(balance => COINGECKO_IDS[balance.asset.toUpperCase()])
    : balances;
}

export type { CryptoHolding, CryptoHoldingsResult };

/** The currencies without a rate, and the day a manual rate must start, when there are any. */
export function rateNotes(
  result: Pick<CryptoHoldingsResult, 'missingRates' | 'missing'>,
): Pick<CryptoHoldingsResult, 'missingRates' | 'missing'> {
  return result.missingRates ? { missingRates: result.missingRates, missing: result.missing } : {};
}

const inside = (range: { from?: string; to?: string }) => (disposal: Disposal) =>
  (!range.from || disposal.date >= range.from) && (!range.to || disposal.date <= range.to);

/** The holdings' value added up; null when a price has no rate to the workspace currency (#787). */
export function portfolioTotal(holdings: readonly CryptoHolding[]): number | null {
  if (holdings.some(holding => holding.value === null)) return null;
  return roundToScale(holdings.reduce((total, holding) => total + (holding.value ?? 0), 0));
}

/**
 * What the workspace's wallets are worth right now.
 *
 * Shared by the crypto page and by the balance sheet, so the portfolio is one
 * number computed one way: balances as the last sync read them off the chain (or
 * as the user entered them for a manual holding), at today's price.
 */
@Injectable()
export class CryptoHoldingsService {
  constructor(
    @InjectRepository(CryptoWallet)
    private readonly walletRepo: Repository<CryptoWallet>,
    @InjectRepository(Transaction)
    private readonly transactionRepo: Repository<Transaction>,
    @InjectRepository(Workspace)
    private readonly workspaceRepo: Repository<Workspace>,
    private readonly priceService: CryptoPriceService,
    private readonly exchangeRatesService: ExchangeRatesService,
    private readonly coins: CryptoCoinsService,
  ) {}

  async getWorkspaceCurrency(workspaceId: string): Promise<string> {
    const workspace = await this.workspaceRepo.findOne({
      where: { id: workspaceId },
      select: {
        id: true,
        currency: true,
      },
    });
    return currencyCodeOrDefault(workspace?.currency);
  }

  /** The zone the workspace's days are cut in. */
  getWorkspaceTimeZone(workspaceId: string): Promise<string> {
    return loadWorkspaceTimeZone(this.workspaceRepo, workspaceId);
  }

  /**
   * Holdings are the balances the last sync read off the chain, summed across the
   * workspace's wallets. They are deliberately NOT derived from the booked
   * transfers: a transfer that fails to import (an unpriceable asset, a rate-limited
   * price lookup) would otherwise move the portfolio silently, and a balance that
   * changed without a transfer — staking accrued in place, a rebasing token — would
   * never show up at all.
   *
   * A token on a chain counts only when it is a built-in coin: the sync matched it by
   * its contract. A coin the workspace chose prices exchange and manual balances only.
   * `save` keeps what the top 250 matched (`CryptoCoinsService.resolve`): a write
   * passes it, a page that only reads does not.
   */
  async getHoldings(
    workspaceId: string,
    currency: string,
    { save = false }: { save?: boolean } = {},
  ): Promise<CryptoHoldingsResult> {
    const wallets = await this.walletRepo.find({
      where: { workspaceId },
      select: {
        id: true,
        balances: true,
        kind: true,
        createdAt: true,
        address: true,
        chainId: true,
        awaitingRate: true,
        awaitingCoin: true,
      },
    });
    const awaiting = wallets.flatMap(wallet => wallet.awaitingRate ?? []);
    const awaitingCoin = awaitingCoinRows(wallets);

    const amountByAsset = new Map<string, string>();
    for (const wallet of wallets) {
      for (const balance of countedBalances(wallet)) {
        amountByAsset.set(
          balance.asset,
          addDecimals(amountByAsset.get(balance.asset) ?? '0', balance.amount),
        );
      }
    }

    if (amountByAsset.size === 0) {
      // Nothing held, maybe all of it sold: no prices are needed, the gains still count.
      const basis = wallets.length > 0 ? await this.costBasis(workspaceId, wallets) : new Map();
      return {
        currency,
        holdings: [],
        unpriced: [],
        ...closedGains(basis, new Set(), awaiting, awaitingCoin),
      };
    }

    const { ids, unknown } = await this.coins.resolve(workspaceId, [...amountByAsset.keys()], {
      save,
    });
    const [usdPrices, usdRate, basis] = await Promise.all([
      this.priceService.getCurrentUsdQuotes(ids, [...amountByAsset.keys()]),
      rateOrNull(this.exchangeRatesService, 'USD', currency, workspaceId),
      this.costBasis(workspaceId, wallets),
    ]);

    const held = [...amountByAsset.entries()].filter(([, amount]) => Number(amount) > 0);
    const shown = new Set(
      held.map(([asset]) => asset).filter(asset => usdPrices[asset] !== undefined),
    );
    // No rate: the prices are USD, so in the workspace currency they are unknown, not face value.
    const unrated = usdRate === null && currency.toUpperCase() !== 'USD';
    const usdToCurrency = usdRate ?? 1;

    return {
      currency,
      holdings: withoutAwaitingBasis(
        held
          .filter(([asset]) => usdPrices[asset] !== undefined)
          .map(([asset, amount]) => {
            const { price, asOf } = usdPrices[asset];
            const value = unrated ? null : roundToScale(Number(amount) * price * usdToCurrency);
            return {
              asset,
              ...(ids[asset] ? { coinId: ids[asset] } : {}),
              amount,
              price: unrated ? null : roundPrice(price * usdToCurrency),
              // CoinGecko failed and the last stored price stands in: say from when (#696).
              ...(asOf ? { priceAsOf: asOf } : {}),
              value,
              ...holdingGain(basis.get(asset), Number(amount), value),
            };
          })
          .sort((a, b) => (b.value ?? 0) - (a.value ?? 0)),
        // A coin with a row waiting for its price has a basis missing that row too.
        [...awaiting, ...awaitingCoin],
      ),
      unpriced: held
        .filter(([asset]) => usdPrices[asset] === undefined)
        // No coin for the ticker: the person picks one. Otherwise only its price is missing.
        .map(([asset, amount]) => ({
          asset,
          amount,
          ...(unknown.includes(asset) ? { needsCoin: true } : {}),
        })),
      ...closedGains(basis, shown, awaiting, awaitingCoin),
      ...(unrated
        ? {
            missingRates: ['USD'],
            missing: [
              {
                currency: 'USD',
                firstDay: todayInZone(await this.getWorkspaceTimeZone(workspaceId)),
              },
            ],
          }
        : {}),
    };
  }

  /**
   * Every acquisition and disposal the workspace has on record, turned into lots.
   * A swap counts on both sides — it is a sale and a purchase, whatever it does to
   * income — so paired rows are deliberately included here, unlike in the income
   * and spending figures. A fee is a disposal of the coin it was paid in, and the
   * money it cost comes back out of the transfer's own value.
   */
  private async costBasis(
    workspaceId: string,
    wallets: LotWallet[],
  ): Promise<Map<string, AssetBasis>> {
    return computeBasisWithDisposals(await this.lotEvents(workspaceId, wallets)).byAsset;
  }

  /** The acquisitions and disposals both the cost basis and the gains report read. */
  private async lotEvents(
    workspaceId: string,
    wallets: LotWallet[],
    ownerByWallet?: Map<string, string | null>,
  ): Promise<LotEvent[]> {
    const rows = await onlyCounted(
      this.transactionRepo
        .createQueryBuilder('t')
        .where('t.workspaceId = :workspaceId', { workspaceId })
        .andWhere('t.cryptoWalletId IS NOT NULL')
        .andWhere('t.cryptoAsset IS NOT NULL'),
      't',
    )
      .andWhere('t.cryptoAmount IS NOT NULL')
      .orderBy('t.transactionDate', 'ASC')
      .getMany();

    return lotEventsFromRows(rows, wallets, ownerByWallet);
  }

  /**
   * Every sale in a period, against the purchases it consumed — what a capital
   * gains return is made of. The holding period is stated rather than judged:
   * whether a year makes a gain tax-free, or a sale short-term, is a question for
   * the user's own tax authority, and Seneca does not answer it for them.
   */
  async realizedGains(
    workspaceId: string,
    range: { from?: string; to?: string } = {},
  ): Promise<CryptoGains> {
    const currency = await this.getWorkspaceCurrency(workspaceId);
    const wallets = await this.walletRepo.find({
      where: { workspaceId },
      select: {
        id: true,
        balances: true,
        kind: true,
        createdAt: true,
        address: true,
        chainId: true,
        awaitingRate: true,
      },
    });
    const { disposals } = computeBasisWithDisposals(await this.lotEvents(workspaceId, wallets));

    const inRange = disposals.filter(inside(range));
    const awaiting = wallets.flatMap(wallet => wallet.awaitingRate ?? []);
    const reported = awaitingGains(inRange, awaiting, range);

    return {
      currency,
      disposals: reported.disposals,
      ...gainTotals(reported.disposals, reported.saleMissing),
      incompleteCount: reported.disposals.filter(disposal => disposal.costIncomplete).length,
      ...awaitingNotes(reported.causes),
    };
  }

  /**
   * The same sales, split by whose wallet they happened in — what a personal
   * tax return is built from. A sale whose coins no purchase backs is still
   * listed: it is the row that needs a human before anything is filed.
   */
  async realizedGainsByOwner(
    workspaceId: string,
    range: { from?: string; to?: string } = {},
  ): Promise<CryptoGainsByOwner> {
    const currency = await this.getWorkspaceCurrency(workspaceId);
    const wallets = await this.walletRepo.find({
      where: { workspaceId },
      select: {
        id: true,
        balances: true,
        kind: true,
        createdAt: true,
        address: true,
        chainId: true,
        connectedByUserId: true,
        awaitingRate: true,
      },
    });
    const ownerByWallet = new Map<string, string | null>(
      wallets.map(wallet => [wallet.id, wallet.connectedByUserId ?? null]),
    );
    const events = await this.lotEvents(workspaceId, wallets, ownerByWallet);
    const owners = [...disposalsByOwner(events).entries()].map(
      ([ownerUserId, disposals]) => [ownerUserId, disposals.filter(inside(range))] as const,
    );
    const byOwner = owners.map(([ownerUserId, disposals]) => ({
      ownerUserId,
      disposals: awaitingGains(disposals, rowsOfOwner(wallets, events, ownerUserId), range)
        .disposals,
    }));
    // Named over every wallet: an owner whose only sale of the period waits has no entry.
    const { causes } = awaitingGains(
      owners.flatMap(([, disposals]) => disposals),
      wallets.flatMap(wallet => wallet.awaitingRate ?? []),
      range,
    );
    return {
      currency,
      byOwner: byOwner.filter(entry => entry.disposals.length > 0),
      ...awaitingNotes(causes),
    };
  }

  /** The portfolio's current value in the workspace currency. */
  async portfolioValue(workspaceId: string): Promise<{ currency: string; value: number | null }> {
    const currency = await this.getWorkspaceCurrency(workspaceId);
    const { holdings, missingRates } = await this.getHoldings(workspaceId, currency, {
      save: true,
    });
    if (!missingRates) return { currency, value: portfolioTotal(holdings) };
    // No USD rate: the snapshot is written in USD, its own currency, so the day is kept and the
    // balance sheet names the missing rate instead of reading it as the workspace currency (#787).
    const usd = await this.getHoldings(workspaceId, 'USD', { save: true });
    return { currency: 'USD', value: portfolioTotal(usd.holdings) };
  }
}
