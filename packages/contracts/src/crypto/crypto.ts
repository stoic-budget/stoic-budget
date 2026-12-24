import * as Schema from 'effect/Schema';
import { DateOnly, MissingRate, Timestamp, type Wire } from '../common/wire';
import { SupportedChainId } from '../requests/crypto';

/** Coin amounts stay decimal strings: 18-decimal tokens overflow a JS number. */
const CoinAmount = Schema.String;

/** What an imported row waits for before it is counted: the person's coin choice, or a price. */
const FlowWait = Schema.Literals(['coin', 'price']);

/** An address we read, a line the user keeps, or a CSV an exchange exported. */
export const CryptoWalletKind = Schema.Literals(['onchain', 'manual', 'exchange']);
export type CryptoWalletKind = Wire<typeof CryptoWalletKind>;

export const CryptoWalletBalance = Schema.Struct({
  /** Ticker, uppercase. */
  asset: Schema.String,
  amount: CoinAmount,
  /** What one unit cost, for a holding entered by hand; absent means unknown, not zero. */
  costPerUnit: Schema.optional(Schema.Number),
});
export type CryptoWalletBalance = Wire<typeof CryptoWalletBalance>;

/** One row of `GET /crypto/wallets`. */
export const CryptoWallet = Schema.Struct({
  id: Schema.String,
  address: Schema.NullOr(Schema.String),
  kind: CryptoWalletKind,
  /** The lines the user typed, for a manual wallet; empty for an on-chain one. */
  balances: Schema.Array(CryptoWalletBalance),
  chainId: Schema.Number,
  chainName: Schema.String,
  label: Schema.NullOr(Schema.String),
  lastSyncedAt: Schema.NullOr(Timestamp),
  lastSyncError: Schema.NullOr(Schema.String),
  /** When it was connected: the page stops waiting for a first sync after a while. */
  createdAt: Timestamp,
  transactionCount: Schema.Number,
});
export type CryptoWallet = Wire<typeof CryptoWallet>;

export const CryptoWalletList = Schema.Array(CryptoWallet);
export type CryptoWalletList = Wire<typeof CryptoWalletList>;

export const CryptoHolding = Schema.Struct({
  asset: Schema.String,
  /** The CoinGecko id it is priced as: the page asks for its logo by this, never by the ticker. */
  coinId: Schema.optionalKey(Schema.String),
  amount: CoinAmount,
  /** Current price of one unit, in the summary currency; null without a USD rate to it. */
  price: Schema.NullOr(Schema.Number),
  /** The day of the last stored price, when CoinGecko gave none today; absent for today's price (#696). */
  priceAsOf: Schema.optionalKey(DateOnly),
  value: Schema.NullOr(Schema.Number),
  /** What one coin cost on average (FIFO); null when no purchase is on record. */
  avgCost: Schema.NullOr(Schema.Number),
  cost: Schema.NullOr(Schema.Number),
  unrealized: Schema.NullOr(Schema.Number),
  unrealizedPercent: Schema.NullOr(Schema.Number),
  /** Profit already taken on this asset, over the whole history; null while a row waits for a rate. */
  realized: Schema.NullOr(Schema.Number),
  /** A disposal had no purchase behind it, so the basis is only part of the story. */
  basisIncomplete: Schema.Boolean,
});
export type CryptoHolding = Wire<typeof CryptoHolding>;

/** `GET /crypto/summary`. */
export const CryptoSummary = Schema.Struct({
  currency: Schema.String,
  /**
   * Current value of every priced holding, in the workspace currency. For a
   * `month` already over: the portfolio as the last sync before its end valued
   * it, with `holdings` empty, since which coins were held then is not kept.
   */
  portfolioValue: Schema.NullOr(Schema.Number),
  /** Booked value of incoming transfers over the window; null while one has no rate. */
  income: Schema.NullOr(Schema.Number),
  /** Booked value of outgoing transfers, including gas, over the window; null likewise. */
  expense: Schema.NullOr(Schema.Number),
  walletCount: Schema.Number,
  holdings: Schema.Array(CryptoHolding),
  /**
   * Held but unpriceable, so deliberately outside `portfolioValue`. `needsCoin`: no coin is
   * known for the ticker (none or several in the top 250, none chosen), so the person picks
   * one; without it the coin is known and only its price is missing for now.
   */
  unpriced: Schema.Array(
    Schema.Struct({
      asset: Schema.String,
      amount: CoinAmount,
      needsCoin: Schema.optionalKey(Schema.Boolean),
    }),
  ),
  /**
   * Coins whose imported rows in the window wait for the person to pick the coin
   * (`waitsFor: 'coin'`) or for its price (`'price'`): `income` and `expense` leave those
   * rows out, so the page says the figure is incomplete and names them. Absent when
   * nothing waits.
   */
  flowsWaiting: Schema.optionalKey(
    Schema.Struct({
      income: Schema.Array(Schema.Struct({ asset: Schema.String, waitsFor: FlowWait })),
      expense: Schema.Array(Schema.Struct({ asset: Schema.String, waitsFor: FlowWait })),
    }),
  ),
  /**
   * Tickers of imported rows that wait for the person's coin choice, sorted, whatever their
   * balance or day: each gets "Choose coin". Absent when none waits.
   */
  awaitingCoin: Schema.optionalKey(Schema.Array(Schema.String)),
  /** ['USD'] when no USD rate to the workspace currency is known: prices, values and gains are null (#787). */
  missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  cost: Schema.NullOr(Schema.Number),
  unrealized: Schema.NullOr(Schema.Number),
  /** Null while a row waits for a rate, as `cost` is. */
  realized: Schema.NullOr(Schema.Number),
  /** Percent move against yesterday's prices; null when a price is missing. */
  portfolioChangeSinceYesterday: Schema.NullOr(Schema.Number),
});
export type CryptoSummary = Wire<typeof CryptoSummary>;

/** One row of `GET /crypto/transactions`. */
export const CryptoTransaction = Schema.Struct({
  id: Schema.String,
  date: Timestamp,
  walletId: Schema.String,
  walletLabel: Schema.NullOr(Schema.String),
  walletAddress: Schema.NullOr(Schema.String),
  walletChainName: Schema.NullOr(Schema.String),
  direction: Schema.Literals(['in', 'out']),
  asset: Schema.NullOr(Schema.String),
  cryptoAmount: Schema.NullOr(CoinAmount),
  /** Booked value in `currency`; null when no price exists for its day (#692). */
  amount: Schema.NullOr(Schema.Number),
  currency: Schema.String,
  /** The counterparty's full address (or an exchange's name for an imported row). */
  counterparty: Schema.NullOr(Schema.String),
  /** The payee the address was named as; null while nobody has named it. */
  addressName: Schema.NullOr(Schema.String),
  txHash: Schema.NullOr(Schema.String),
});
export type CryptoTransaction = Wire<typeof CryptoTransaction>;

/** `PUT /crypto/transactions/:id/address-name`: the payee the address's transfers now belong to. */
export const CryptoAddressNamed = Schema.Struct({ payeeId: Schema.String, name: Schema.String });
export type CryptoAddressNamed = Wire<typeof CryptoAddressNamed>;

export const CryptoTransactionList = Schema.Array(CryptoTransaction);
export type CryptoTransactionList = Wire<typeof CryptoTransactionList>;

/** `GET /crypto/history`: the portfolio's value on the days a sync recorded it. */
export const CryptoHistory = Schema.Struct({
  currency: Schema.String,
  /** A day's value is null when its snapshot is in a currency with no rate to `currency` (#787). */
  series: Schema.Array(Schema.Struct({ date: Schema.String, value: Schema.NullOr(Schema.Number) })),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** Currencies of snapshots with no rate to `currency`. */
  missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type CryptoHistory = Wire<typeof CryptoHistory>;

export const CryptoDisposal = Schema.Struct({
  /** Unique within the report: same coin, same day, same size can happen twice. */
  id: Schema.String,
  asset: Schema.String,
  /** When it was sold. */
  date: Schema.String,
  /** Coins sold, as far as a purchase backs them. */
  amount: Schema.Number,
  /** Proceeds, cost and gain are null while a row of the coin waiting for a rate could change them. */
  proceeds: Schema.NullOr(Schema.Number),
  cost: Schema.NullOr(Schema.Number),
  gain: Schema.NullOr(Schema.Number),
  /** When the oldest consumed purchase was made; null when none did. */
  acquiredOn: Schema.NullOr(Schema.String),
  heldDays: Schema.NullOr(Schema.Number),
  /** Coins in this sale that no purchase backs. */
  uncoveredAmount: Schema.Number,
  uncoveredProceeds: Schema.Number,
  /** True when part of the sale has no cost to measure against. */
  costIncomplete: Schema.Boolean,
  /** The sale has no price for its day: its figures are 0 and count in no total (#692). */
  proceedsUnknown: Schema.optional(Schema.Boolean),
});
export type CryptoDisposal = Wire<typeof CryptoDisposal>;

/** `GET /crypto/gains`: the sales in a year (or ever) and what they had cost. */
export const CryptoGains = Schema.Struct({
  currency: Schema.String,
  disposals: Schema.Array(CryptoDisposal),
  /** Null while a row waiting for a rate leaves the total unknown. */
  proceeds: Schema.NullOr(Schema.Number),
  cost: Schema.NullOr(Schema.Number),
  gain: Schema.NullOr(Schema.Number),
  /** Sales with coins no purchase backs; their gain is not a finished number. */
  incompleteCount: Schema.Number,
  /** Currencies without a rate that the report waits for. */
  missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
});
export type CryptoGains = Wire<typeof CryptoGains>;

export const ChainFamily = Schema.Literals(['evm', 'tron', 'bitcoin', 'solana']);
export type ChainFamily = Wire<typeof ChainFamily>;

export const CryptoNetwork = Schema.Struct({
  chainId: SupportedChainId,
  name: Schema.String,
  family: ChainFamily,
  nativeAsset: Schema.String,
});
export type CryptoNetwork = Wire<typeof CryptoNetwork>;

/** `GET /crypto/networks`. */
export const CryptoNetworkList = Schema.Array(CryptoNetwork);
export type CryptoNetworkList = Wire<typeof CryptoNetworkList>;

/** `GET /crypto/gains/by-owner`: the sales split by whose wallet they happened in. */
export const CryptoGainsByOwner = Schema.Struct({
  currency: Schema.String,
  byOwner: Schema.Array(
    Schema.Struct({
      ownerUserId: Schema.NullOr(Schema.String),
      disposals: Schema.Array(CryptoDisposal),
    }),
  ),
  missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
});
export type CryptoGainsByOwner = Wire<typeof CryptoGainsByOwner>;

/** `POST /crypto/wallets/:id/sync`: movements booked and already known. */
export const CryptoSyncResult = Schema.Struct({
  imported: Schema.Number,
  skipped: Schema.Number,
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** Currencies without a rate that rows were left out for. */
  missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type CryptoSyncResult = Wire<typeof CryptoSyncResult>;

/** `DELETE /crypto/wallets/:id` and `DELETE /crypto/holdings/:asset`. */
export const CryptoRemoved = Schema.Struct({ success: Schema.Boolean });
export type CryptoRemoved = Wire<typeof CryptoRemoved>;
