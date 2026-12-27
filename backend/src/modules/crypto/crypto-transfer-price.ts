import type { Logger } from '@nestjs/common';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../exchange-rates/rate-lookup';
import { COINGECKO_IDS } from './crypto.constants';
import type { CoinIds, CryptoPriceService } from './crypto-price.service';
import type { ChainTransfer } from './crypto-transfer.mapper';
import type { PricedFee, TransferPrice } from './crypto-transfer-row';

/**
 * The only coins a chain transfer is priced as: the built-in list, whose tokens the
 * sync matched by contract. A coin a workspace chose never prices a chain transfer, so
 * a token calling itself by its ticker stays unpriced and out of every figure.
 */
export const CHAIN_COIN_IDS: CoinIds = COINGECKO_IDS;

/** A day with a price but no rate from USD to the workspace currency. */
export const NO_RATE = Symbol('no rate');

/**
 * What a transfer is booked at: null price for a known coin on a day no source will ever serve
 * (#692), `undefined` to skip it (no price yet, or a token nobody knows), `NO_RATE` when only
 * the exchange rate is missing.
 */
export async function priceTransfer(
  deps: { prices: CryptoPriceService; rates: ExchangeRatesService; logger: Logger },
  transfer: ChainTransfer,
  currency: string,
  workspaceId: string,
): Promise<TransferPrice | null | undefined | typeof NO_RATE> {
  const date = new Date(transfer.timestamp * 1000);
  const usdPrice = await deps.prices.getUsdPrice(CHAIN_COIN_IDS, transfer.asset, date);
  // No price: a token no source knows (spam), or a day the source has not priced
  // yet, is skipped and asked about again next sync. Only a day older than the
  // free tier serves, which will never get a price, is written without one (#692).
  if (usdPrice === null) {
    return deps.prices.neverPriced(CHAIN_COIN_IDS, transfer.asset, date) ? null : undefined;
  }
  const usdRate = await rateOrNull(deps.rates, 'USD', currency, workspaceId, date);
  if (usdRate === null) {
    return NO_RATE;
  }
  // A fee we cannot price is dropped from the row rather than taking the whole
  // transfer down with it: the transfer itself is the fact worth keeping.
  return { usdPrice, usdRate, fee: await priceFee(deps, transfer, date, workspaceId) };
}

/** The fee folded onto a transfer, priced; null when there is none or no price. */
async function priceFee(
  { prices, logger }: { prices: CryptoPriceService; logger: Logger },
  transfer: ChainTransfer,
  date: Date,
  workspaceId: string,
): Promise<PricedFee | null> {
  if (!transfer.fee) {
    return null;
  }
  const usdPrice = await prices
    .getUsdPrice(CHAIN_COIN_IDS, transfer.fee.asset, date)
    .catch(() => null);
  if (usdPrice === null) {
    logger.warn(
      `No price for fee asset ${transfer.fee.asset} in workspace ${workspaceId}; booking the transfer without it`,
    );
    return null;
  }
  return {
    asset: transfer.fee.asset,
    amount: transfer.fee.amount,
    usdValue: Number(transfer.fee.amount) * usdPrice,
  };
}
