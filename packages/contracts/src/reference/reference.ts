import * as Schema from 'effect/Schema';
import { DateOnly, DecimalString, MissingRate, Timestamp, type Wire } from '../common/wire';

export const CategoryType = Schema.Literals(['income', 'expense']);
export type CategoryType = Wire<typeof CategoryType>;

export const CategorySource = Schema.Literals(['system', 'user', 'parsing']);
export type CategorySource = Wire<typeof CategorySource>;

export { BUSINESS_ONLY_CATEGORY_KEYS } from './business-only-categories';

const categoryFields = {
  id: Schema.String,
  workspaceId: Schema.String,
  userId: Schema.NullOr(Schema.String),
  name: Schema.String,
  type: CategoryType,
  parentId: Schema.NullOr(Schema.String),
  isSystem: Schema.Boolean,
  /** The stable name of a system category; null for the user's own. */
  systemKey: Schema.optional(Schema.NullOr(Schema.String)),
  source: CategorySource,
  isEnabled: Schema.Boolean,
  color: Schema.NullOr(Schema.String),
  icon: Schema.NullOr(Schema.String),
  stoicClass: Schema.NullOr(Schema.String),
  helpsOthers: Schema.NullOr(Schema.Boolean),
  /** Spending here matters for the tax return: the tax-year report and the tax pack. */
  taxRelevant: Schema.Boolean,
  createdAt: Timestamp,
  updatedAt: Timestamp,
};

/** A category as it appears inside another one (`parent`, `children`): no relations of its own. */
export const CategoryRef = Schema.Struct(categoryFields);
export type CategoryRef = Wire<typeof CategoryRef>;

/** One row of `GET /categories` (and `GET /categories/:id`). */
export const CategoryItem = Schema.Struct({
  ...categoryFields,
  parent: Schema.NullOr(CategoryRef),
  children: Schema.Array(CategoryRef),
});
export type CategoryItem = Wire<typeof CategoryItem>;

export const CategoryList = Schema.Array(CategoryItem);
export type CategoryList = Wire<typeof CategoryList>;

/** One row of `GET /branches`. */
export const BranchItem = Schema.Struct({
  id: Schema.String,
  workspaceId: Schema.String,
  name: Schema.String,
  code: Schema.NullOr(Schema.String),
  address: Schema.NullOr(Schema.String),
  isActive: Schema.Boolean,
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type BranchItem = Wire<typeof BranchItem>;

export const BranchList = Schema.Array(BranchItem);
export type BranchList = Wire<typeof BranchList>;

/** What kind of account a wallet is: where it is listed, and whether its balance is a debt. */
export const WalletType = Schema.Literals([
  'checking',
  'cash',
  'savings',
  'deposit',
  'brokerage',
  'credit_card',
  'loan',
]);
export type WalletType = Wire<typeof WalletType>;

/** The latest statement of an account with a closing balance, held against the balance booked. */
export const WalletReconciliation = Schema.Struct({
  statementId: Schema.String,
  date: DateOnly,
  statementBalance: Schema.Number,
  computedBalance: Schema.Number,
  matches: Schema.Boolean,
});
export type WalletReconciliation = Wire<typeof WalletReconciliation>;

/**
 * The bank's balance the person last confirmed, and whether the books still
 * agree with it on that day (a row edited or removed since can undo a match).
 */
export const WalletBalanceCheck = Schema.Struct({
  date: DateOnly,
  bankBalance: Schema.Number,
  stillMatches: Schema.Boolean,
});
export type WalletBalanceCheck = Wire<typeof WalletBalanceCheck>;

/** One row of `GET /wallets`. */
export const WalletItem = Schema.Struct({
  id: Schema.String,
  workspaceId: Schema.String,
  userId: Schema.String,
  name: Schema.String,
  type: WalletType,
  accountNumber: Schema.NullOr(Schema.String),
  bankName: Schema.NullOr(Schema.String),
  currency: Schema.String,
  initialBalance: DecimalString,
  isActive: Schema.Boolean,
  ownerMemberId: Schema.NullOr(Schema.String),
  /** New rows of the account are born hidden from the other members. */
  keepPrivate: Schema.Boolean,
  /** Whether the account counts in net worth; it counts everywhere else either way. */
  includeInNetWorth: Schema.Boolean,
  /**
   * A credit card's limit in the account's currency, or null when none is set.
   * Information only: no total, balance or net worth counts it.
   */
  creditLimit: Schema.NullOr(DecimalString),
  /**
   * Opening balance plus the counted rows booked to it, in the account's currency
   * (a row in another one at the rate of its day); below zero for a debt. Null while a row
   * is in a currency with no rate on its day (`unconvertedCurrencies`): never a smaller sum.
   */
  balance: Schema.NullOr(Schema.Number),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** Currencies of rows in another currency with no rate on their day: they make `balance` null. */
  unconvertedCurrencies: Schema.Array(Schema.String),
  transactionCount: Schema.Number,
  /** Rows of the account still waiting in Review: not in the balance until approved. */
  pendingReviewCount: Schema.Number,
  /** What those rows add up to in the account's currency (income minus spending); null when a row has no rate. */
  pendingReviewAmount: Schema.NullOr(Schema.Number),
  /** Date of the latest counted row, or null when there is none yet. */
  lastActivityAt: Schema.NullOr(DateOnly),
  reconciliation: Schema.NullOr(WalletReconciliation),
  /** The last time the person held the balance against the bank's figure and it matched. */
  balanceCheck: Schema.NullOr(WalletBalanceCheck),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type WalletItem = Wire<typeof WalletItem>;

export const WalletList = Schema.Array(WalletItem);
export type WalletList = Wire<typeof WalletList>;

/**
 * `GET /wallets/summary`: active accounts summed in the workspace currency.
 * Debts are positive here (what is owed). A currency with no rate is not
 * folded in at 1:1; it is listed under `unconverted` instead.
 */
export const WalletSummary = Schema.Struct({
  currency: Schema.String,
  /** The totals are null while an account's currency has no rate: see `unconverted`. */
  assets: Schema.NullOr(Schema.Number),
  debts: Schema.NullOr(Schema.Number),
  /** Part of `assets` that no account holds: banks without one, rows booked to none. */
  outsideAccounts: Schema.NullOr(Schema.Number),
  /**
   * Part of `assets` that cards and loans paid past zero hold: the bank owes it back.
   * Optional so a client reading an older server keeps working: absent reads as none.
   */
  overpaidDebts: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  unconverted: Schema.Array(
    Schema.Struct({ currency: Schema.String, assets: Schema.Number, debts: Schema.Number }),
  ),
});
export type WalletSummary = Wire<typeof WalletSummary>;

/** `GET /wallets/:id/series`: the balance at the end of each day it moved. */
export const WalletSeries = Schema.Array(Schema.Struct({ date: DateOnly, balance: Schema.Number }));
export type WalletSeries = Wire<typeof WalletSeries>;

/**
 * `GET /wallets/coverage`: how far each bank account's statements reach. An
 * account (`kind: 'account'`) is an active one fed by bank statements; a bank
 * (`kind: 'bank'`) is a bank whose statements no account holds yet, named by
 * its bank and the last four characters of its number, never the whole number.
 */
export const WalletCoverage = Schema.Struct({
  rows: Schema.Array(
    Schema.Struct({
      kind: Schema.Literals(['account', 'bank']),
      walletId: Schema.NullOr(Schema.String),
      /** The account's name; null for a bank, which the page names by `bankName`. */
      name: Schema.NullOr(Schema.String),
      bankName: Schema.NullOr(Schema.String),
      accountTail: Schema.NullOr(Schema.String),
      /** The last day its statements cover. */
      dataTo: Schema.NullOr(DateOnly),
      /** Its rows still waiting in Review. */
      pendingReview: Schema.Number,
      /** The account's currency, which `reconciliation` is in; null for a bank. */
      currency: Schema.NullOr(Schema.String),
      reconciliation: Schema.NullOr(WalletReconciliation),
    }),
  ),
});
export type WalletCoverage = Wire<typeof WalletCoverage>;

/**
 * `GET /wallets/balance-days?month=`: what each everyday account (checking, cash,
 * card) held at the end of every day of the month, in the workspace currency at
 * that day's rate. Every day of the month is listed; where the lines end (today)
 * is the reader's to say, in their own time zone.
 */
export const WalletBalanceDays = Schema.Struct({
  currency: Schema.String,
  accounts: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      type: WalletType,
      currency: Schema.String,
    }),
  ),
  days: Schema.Array(
    Schema.Struct({
      date: DateOnly,
      /** By account id; null on a day with no rate for the account's currency. */
      balances: Schema.Record(Schema.String, Schema.NullOr(Schema.Number)),
    }),
  ),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** Account currencies with no rate on some day of the month. */
  unconverted: Schema.Array(Schema.String),
});
export type WalletBalanceDays = Wire<typeof WalletBalanceDays>;

/**
 * A bank statement as the Accounts pages list it: one no account holds yet
 * (`GET /wallets/unlinked-statements`) or one of an account (`GET /wallets/:id/statements`).
 */
export const AccountStatement = Schema.Struct({
  id: Schema.String,
  fileName: Schema.String,
  bankName: Schema.String,
  accountNumber: Schema.NullOr(Schema.String),
  currency: Schema.String,
  dateFrom: Schema.NullOr(DateOnly),
  dateTo: Schema.NullOr(DateOnly),
  balanceStart: Schema.NullOr(Schema.Number),
  balanceEnd: Schema.NullOr(Schema.Number),
  transactionCount: Schema.Number,
  /**
   * For a statement no account holds: the one active account with its number and
   * currency, if exactly one exists. For an account's own statement: that account.
   */
  suggestedWalletId: Schema.NullOr(Schema.String),
});
export type AccountStatement = Wire<typeof AccountStatement>;

export const AccountStatementList = Schema.Array(AccountStatement);
export type AccountStatementList = Wire<typeof AccountStatementList>;

/** `POST /wallets/:id/statements`. */
export const AttachStatementsResult = Schema.Struct({ attached: Schema.Number });
export type AttachStatementsResult = Wire<typeof AttachStatementsResult>;

/**
 * `GET /categories/:id/usage-count`: what deleting the category would touch, so every
 * row and statement filed under it, suspected copies included; `total` adds the two.
 * `GET /categories/usage/counts`: how often each category is used, so `transactions`
 * and `total` count each charge once (no suspected copies, no statements).
 */
export const CategoryUsageCount = Schema.Struct({
  transactions: Schema.Number,
  statements: Schema.Number,
  total: Schema.Number,
  /** Date of the latest transaction in the category; null when none. Only in the workspace-wide counts. */
  lastUsedAt: Schema.optional(Schema.NullOr(DateOnly)),
});
export type CategoryUsageCount = Wire<typeof CategoryUsageCount>;

/** What a merge moves, counted by kind. `other` is payees, subscriptions, tax rules, invoice lines and the like. */
export const CategoryMergeCounts = Schema.Struct({
  transactions: Schema.Number,
  statements: Schema.Number,
  rules: Schema.Number,
  budgets: Schema.Number,
  other: Schema.Number,
});
export type CategoryMergeCounts = Wire<typeof CategoryMergeCounts>;

/** `GET /categories/:id/merge-preview`: what moves, and the budgets that need a decision. */
export const CategoryMergePreview = Schema.Struct({
  ...CategoryMergeCounts.fields,
  /** Budgets of both categories for the same period: the person picks a limit. */
  conflicts: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      periodType: Schema.String,
      currency: Schema.String,
      keptLimit: Schema.Number,
      removedLimit: Schema.Number,
      /** Adding the two is possible only in one currency. */
      canAdd: Schema.Boolean,
    }),
  ),
});
export type CategoryMergePreview = Wire<typeof CategoryMergePreview>;

/** `POST /categories/:id/merge`: what moved. */
export const CategoryMergeResult = Schema.Struct({
  ...CategoryMergeCounts.fields,
  intoId: Schema.String,
});
export type CategoryMergeResult = Wire<typeof CategoryMergeResult>;

/** `GET /categories/usage/counts`: the usage of every category, by id. */
export const CategoryUsageCounts = Schema.Record(Schema.String, CategoryUsageCount);
export type CategoryUsageCounts = Wire<typeof CategoryUsageCounts>;

/** `POST /data-entry/custom-fields/icon`: where the uploaded icon is served. */
export const UploadedIcon = Schema.Struct({ url: Schema.String });
export type UploadedIcon = Wire<typeof UploadedIcon>;

/** `PATCH /storage/files/:id/category`: the statement's category once changed. */
export const FileCategoryUpdate = Schema.Struct({
  categoryId: Schema.NullOr(Schema.String),
  category: Schema.NullOr(CategoryRef),
});
export type FileCategoryUpdate = Wire<typeof FileCategoryUpdate>;
