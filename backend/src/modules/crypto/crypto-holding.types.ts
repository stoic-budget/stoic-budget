/** What `CryptoHoldingsService.getHoldings` answers; kept apart so the service stays readable. */

export interface CryptoHolding {
  asset: string;
  /** The CoinGecko id it is priced as; the page asks for the logo by it. */
  coinId?: string;
  /** Amount held, as a decimal string. */
  amount: string;
  /** Current price of one unit, in the workspace currency. */
  price: number | null;
  /** The day of that price when CoinGecko gave none today and the last stored one stands in. */
  priceAsOf?: string;
  /** Current value in the workspace currency. */
  value: number | null;
  /** What one coin cost on average (FIFO), or null when nothing is known. */
  avgCost: number | null;
  /** What the coins held cost, at that average. */
  cost: number | null;
  /** Value minus cost: profit not taken yet. */
  unrealized: number | null;
  unrealizedPercent: number | null;
  /** Profit already taken on this asset, over the whole history we hold; null while a row waits. */
  realized: number | null;
  /** A disposal had no purchase behind it, so the basis is only part of the story. */
  basisIncomplete: boolean;
}

export interface CryptoHoldingsResult {
  currency: string;
  holdings: CryptoHolding[];
  /**
   * Assets the wallets hold that no price source knows. They are left out of the
   * total rather than counted at zero — but counted here, so the page can say so
   * instead of quietly showing a smaller portfolio than the user has.
   */
  unpriced: { asset: string; amount: string; needsCoin?: boolean }[];
  /** Gains realised on coins no priced holding carries: sold out, or held unpriced (#655). */
  realizedClosed: number | null;
  closedBasisIncomplete: boolean;
  /** What movements not stored for want of a rate lack: until then the gains are unknown. */
  waiting?: Array<{ currency: string; firstDay: string }>;
  /** ['USD'] when there is no USD rate to the workspace currency: prices and values are then null (#787). */
  missingRates?: string[];
  missing?: Array<{ currency: string; firstDay: string }>;
}
