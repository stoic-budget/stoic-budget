import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';
import { DateOnly, DecimalString, MissingRate, Timestamp, type Wire } from '../common/wire';
import { PayeeRef } from '../payees/payees';
import { PaymentType } from './payment-type';

export const TransactionType = Schema.Literals(['income', 'expense']);
export type TransactionType = Wire<typeof TransactionType>;

const Named = Schema.Struct({ id: Schema.String, name: Schema.String });

/**
 * Which step set a row's category. On a row nobody confirmed yet, every source
 * but `manual`, `rule` and `default` is a suggestion the person still accepts.
 */
export const TransactionCategorySource = Schema.Literals([
  'manual',
  'rule',
  'keyword',
  'learned',
  'history',
  'ai',
  'default',
  'kind',
  'brand',
  'receipt',
]);
export type TransactionCategorySource = Wire<typeof TransactionCategorySource>;

/**
 * One row of `GET /transactions` (inside the `{ data }` envelope). Money and
 * rates are decimal strings: read them with `Number(...)`. Private rows arrive
 * with placeholder counterparty text, never null.
 */
export const TransactionListItem = Schema.Struct({
  id: Schema.String,
  statementId: Schema.NullOr(Schema.String),
  /**
   * True when the statement is only the one-line CSV generated for a row typed
   * in by hand without a file: there is no document to open. Absent where the
   * statement was not loaded.
   */
  generatedDocument: Schema.optional(Schema.Boolean),
  /** Set when the row came from a synced crypto wallet instead of a statement. */
  cryptoWalletId: Schema.NullOr(Schema.String),
  transactionDate: DateOnly,
  transactionType: TransactionType,
  isVerified: Schema.Boolean,
  documentNumber: Schema.NullOr(Schema.String),
  counterpartyName: Schema.String,
  counterpartyBin: Schema.NullOr(Schema.String),
  counterpartyAccount: Schema.NullOr(Schema.String),
  counterpartyBank: Schema.NullOr(Schema.String),
  paymentPurpose: Schema.String,
  /** How the bank says the money moved; empty unless the statement's parser sets it. */
  paymentType: Schema.optional(Schema.NullOr(PaymentType)),
  debit: Schema.NullOr(DecimalString),
  credit: Schema.NullOr(DecimalString),
  currency: Schema.String,
  exchangeRate: Schema.NullOr(DecimalString),
  amountForeign: Schema.NullOr(DecimalString),
  /** The currency of `amountForeign`; null is unknown (never the row's or the workspace's). */
  amountForeignCurrency: Schema.NullOr(Schema.String),
  categoryId: Schema.NullOr(Schema.String),
  branchId: Schema.NullOr(Schema.String),
  walletId: Schema.NullOr(Schema.String),
  article: Schema.NullOr(Schema.String),
  comments: Schema.NullOr(Schema.String),
  category: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      isEnabled: Schema.Boolean,
      isSystem: Schema.Boolean,
      source: Schema.Literals(['system', 'user', 'parsing']),
      /** `expense` for a spending category: money in on it is a refund. */
      type: Schema.optionalKey(Schema.Literals(['income', 'expense'])),
    }),
  ),
  branch: Schema.NullOr(Named),
  wallet: Schema.NullOr(Named),
  /** The signed amount in the row's currency; `debit`/`credit` say which side. */
  amount: Schema.NullOr(DecimalString),
  /** Whose row it is; null when it belongs to the household. */
  ownerMemberId: Schema.NullOr(Schema.String),
  /** Hidden from everyone but its owner, who alone still sees the merchant. */
  isPrivate: Schema.Boolean,
  /** The owner's real category of a private row; null for everybody else. */
  privateCategoryId: Schema.NullOr(Schema.String),
  /** Left out of every income and spending figure; balances and net worth still count it. */
  excludedFromBudgets: Schema.Boolean,
  /** Moved to an own account the app does not track; with `excludedFromBudgets`. */
  movedToOwnAccount: Schema.Boolean,
  ownAccountName: Schema.NullOr(Schema.String),
  /** A crypto row the person counts as income or spending; false on every other row. */
  countsAsFlow: Schema.Boolean,
  /**
   * The bank still holds the row as pending: shown, dimmed, but counted nowhere
   * (no balance, budget, report or Review) until the booked version replaces it.
   */
  isPending: Schema.Boolean,
  transferPairId: Schema.NullOr(Schema.String),
  transferPairSource: Schema.NullOr(Schema.Literals(['auto', 'manual', 'rejected', 'mirror'])),
  transferPairKind: Schema.NullOr(
    Schema.Literals(['transfer', 'reimbursement', 'investment', 'adjustment']),
  ),
  /** The expense this income pays back. */
  reimbursementOfId: Schema.NullOr(Schema.String),
  /**
   * Set on each part of a split row (the parts share it): the drawer offers
   * "Undo split" and no "Duplicate" on a part. Optional: not every answer
   * built from these fields reads it from a stored row.
   */
  splitGroupId: Schema.optional(Schema.NullOr(Schema.String)),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type TransactionListItem = Wire<typeof TransactionListItem>;

export const TransactionList = Schema.Array(TransactionListItem);
export type TransactionList = Wire<typeof TransactionList>;

/** Where a listed row stands with the budgets of its category (see `budget` below). */
const ListedRowBudget = Schema.Union([
  /**
   * Every budget whose spent figure includes the row: the budgets on its
   * category and on each category above it whose window holds its day, nearest first.
   */
  Schema.Struct({ state: Schema.Literal('counted'), budgets: Schema.Array(Named) }),
  Schema.Struct({ state: Schema.Literals(['out', 'later']) }),
]);
export type ListedRowBudget = Wire<typeof ListedRowBudget>;

/**
 * A row of `GET /transactions`, with the expense it pays back: its day and
 * merchant, or `hidden` with neither when it is another member's private row.
 */
const ListedTransaction = Schema.Struct({
  ...TransactionListItem.fields,
  reimbursementOf: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      transactionDate: Schema.NullOr(DateOnly),
      counterpartyName: Schema.NullOr(Schema.String),
      hidden: Schema.Boolean,
    }),
  ),
  /**
   * A copy of another row (a scan matched to its bank row, an overlapping
   * import): listed, but counted in no figure. The server always sends it;
   * optional so rows built by hand (fixtures, the edit page) need not.
   */
  isDuplicate: Schema.optional(Schema.Boolean),
  /** On interest split off a loan payment: that payment. It counts only while the payment does. */
  loanInterestOfId: Schema.optional(Schema.NullOr(Schema.String)),
  /**
   * The wallet's balance right after this row, with `running_balance=1`; null
   * for a row without a wallet or one that does not count yet.
   */
  runningBalance: Schema.optional(Schema.NullOr(DecimalString)),
  /** The other leg's wallet of a transfer, with `running_balance=1`. */
  transferPairWallet: Schema.optional(Schema.NullOr(Named)),
  /**
   * Where the row stands with the budgets, by the rule their spent figures
   * follow. Null when no budget covers its category (or a category above it) on
   * its day, a row without a category included (an adjustment arrives without
   * one), and for a caller without `budget.view`. `out`: it counts in none as it
   * stands (left out, a transfer leg, income that is no refund, uncounted crypto,
   * a statement whose reading failed). `later`: it counts once it is confirmed,
   * booked by the bank, read, or no longer a suspected copy, or once the row it
   * hangs on is. Sent by `GET /transactions` and the MCP list; optional so rows
   * built by hand need not.
   */
  budget: Schema.optional(Schema.NullOr(ListedRowBudget)),
  /** Who was paid; null on another member's private row. Groups a statement's rows by payee. */
  payee: Schema.optional(Schema.NullOr(PayeeRef)),
  /** Which step set the category; tells a suggestion from a decision. */
  categorySource: Schema.optional(Schema.NullOr(TransactionCategorySource)),
  /** The parts of one split share the group: the drawer offers to undo it. */
  splitGroupId: Schema.optional(Schema.NullOr(Schema.String)),
  splitIndex: Schema.optional(Schema.NullOr(Schema.Number)),
});

/** The rows of `GET /transactions`, read out of the `{ data }` envelope. */
export const ListedTransactions = Schema.Array(ListedTransaction);
export type ListedTransactions = Wire<typeof ListedTransactions>;

/** `GET /transactions` as a page, envelope and all. `items` repeats `data` for older clients. */
export const TransactionListPage = Schema.Struct({
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  data: Schema.Array(ListedTransaction),
  items: Schema.Array(ListedTransaction),
  total: Schema.Number,
  page: Schema.Number,
  limit: Schema.Number,
});
export type TransactionListPage = Wire<typeof TransactionListPage>;

/**
 * `GET /transactions/:id/transfer-candidates` and `/reimbursement-candidates`:
 * rows that could be the other side, without their category, branch or wallet.
 */
const CandidateRow = TransactionListItem.mapFields(Struct.omit(['category', 'branch', 'wallet']));

export const TransactionCandidates = Schema.Struct({
  data: Schema.Array(CandidateRow),
});
export type TransactionCandidates = Wire<typeof TransactionCandidates>;

/**
 * `GET /transactions/:id/reimbursement-candidates`: the same rows, the expenses
 * someone still owes for first (`owed`), then the nearest in amount.
 */
export const ReimbursementCandidates = Schema.Struct({
  data: Schema.Array(Schema.Struct({ ...CandidateRow.fields, owed: Schema.Boolean })),
});
export type ReimbursementCandidates = Wire<typeof ReimbursementCandidates>;

const DuplicateRow = Schema.Struct({
  id: Schema.String,
  date: DateOnly,
  amount: Schema.NullOr(DecimalString),
  counterparty: Schema.String,
  purpose: Schema.String,
  statementId: Schema.NullOr(Schema.String),
});

/** `GET /transactions/duplicates/detect`: groups of rows that look like one payment. */
export const DuplicateGroups = Schema.Struct({
  totalGroups: Schema.Number,
  groups: Schema.Array(
    Schema.Struct({
      master: DuplicateRow,
      duplicates: Schema.Array(
        Schema.Struct({
          ...DuplicateRow.fields,
          similarity: Schema.Number,
          matchType: Schema.Literals(['exact', 'fuzzy', 'semantic', 'hybrid']),
          matchedFields: Schema.Array(Schema.String),
        }),
      ),
      confidence: Schema.Number,
    }),
  ),
});
export type DuplicateGroups = Wire<typeof DuplicateGroups>;
