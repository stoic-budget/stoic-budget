import * as Schema from 'effect/Schema';
import {
  BooleanInput,
  IsoDateString,
  isAtMostThreeDecimals,
  isWithinAmountLimit,
  NumericInput,
  optionalNullable,
  PageInput,
  StringListInput,
} from '../common/requests';
import type { Wire } from '../common/wire';
import { PaymentType } from '../transactions/payment-type';

export const UpdateTransactionBody = Schema.Struct({
  transactionDate: optionalNullable(IsoDateString),
  documentNumber: optionalNullable(Schema.String),
  counterpartyName: optionalNullable(Schema.String),
  counterpartyBin: optionalNullable(Schema.String),
  counterpartyAccount: optionalNullable(Schema.String),
  counterpartyBank: optionalNullable(Schema.String),
  // Only the column's ceiling here (#1725): the editor sends a row's figures back on every edit, and
  // a row stored past its currency's limit must stay editable. The service checks one that changes.
  debit: optionalNullable(Schema.Finite.check(isWithinAmountLimit)),
  credit: optionalNullable(Schema.Finite.check(isWithinAmountLimit)),
  amountForeign: optionalNullable(Schema.Finite.check(isWithinAmountLimit)),
  amountForeignCurrency: optionalNullable(Schema.String.check(Schema.isBetweenLength(3, 10))),
  exchangeRate: optionalNullable(Schema.Finite),
  amount: optionalNullable(Schema.Finite.check(isWithinAmountLimit)),
  currency: optionalNullable(Schema.String),
  paymentPurpose: optionalNullable(Schema.String),
  categoryId: optionalNullable(Schema.String.check(Schema.isUUID())),
  branchId: optionalNullable(Schema.String.check(Schema.isUUID())),
  walletId: optionalNullable(Schema.String.check(Schema.isUUID())),
  /**
   * Which member of the household the row belongs to. `null` hands it back to
   * the household as shared, which is why it is nullable rather than just
   * optional: leaving it out means "do not touch", sending null means "shared".
   */
  ownerMemberId: optionalNullable(Schema.String.check(Schema.isUUID())),
  article: optionalNullable(Schema.String),
  activityType: optionalNullable(Schema.String),
  transactionType: optionalNullable(Schema.Literals(['income', 'expense'])),
  comments: optionalNullable(Schema.String),
  isVerified: optionalNullable(Schema.Boolean),
  /**
   * Hides what the row was from the rest of the household. Only its owner may
   * set it, and only on a row that is theirs.
   */
  isPrivate: optionalNullable(Schema.Boolean),
  /**
   * Leaves the row out of budgets, reports, the dashboard and the forecast, or
   * brings it back. Balances, net worth and tax keep counting it either way.
   * Not nullable: the column always holds a decision, so there is nothing to clear.
   */
  excludedFromBudgets: Schema.optional(Schema.Boolean),
  /**
   * Marks an expense as money moved to an own account the app does not track
   * (neither spending nor income; it also leaves the row out of budgets), or
   * undoes that. Only an unpaired expense takes true. Counting the row in
   * budgets again by hand undoes it too.
   */
  movedToOwnAccount: Schema.optional(Schema.Boolean),
  /** The account's name; blank or null for none. Used with `movedToOwnAccount: true`. */
  ownAccountName: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(120)))),
  /**
   * Counts a crypto row as income or spending (a payment made in crypto), or
   * stops counting it. Only an unpaired crypto row with an amount takes true;
   * true also brings the row back into budgets. Not nullable, as above.
   */
  countsAsFlow: Schema.optional(Schema.Boolean),
  /**
   * Marks this one row as mattering for the tax return, or not, whatever its
   * category says. Null hands the decision back to the category.
   */
  taxRelevant: optionalNullable(Schema.Boolean),
});
export type UpdateTransactionBody = Wire<typeof UpdateTransactionBody>;

export const SplitPartInput = Schema.Struct({
  amount: Schema.Finite.check(isAtMostThreeDecimals, Schema.isGreaterThan(0), isWithinAmountLimit),
  categoryId: optionalNullable(Schema.String.check(Schema.isUUID())),
  paymentPurpose: optionalNullable(Schema.String.check(Schema.isMaxLength(500))),
  comments: optionalNullable(Schema.String.check(Schema.isMaxLength(1000))),
});
export type SplitPartInput = Wire<typeof SplitPartInput>;

export const SplitTransactionBody = Schema.Struct({
  parts: Schema.Array(SplitPartInput).check(Schema.isMinLength(2), Schema.isMaxLength(20)),
});
export type SplitTransactionBody = Wire<typeof SplitTransactionBody>;

export const BulkUpdateItemInput = Schema.Struct({
  id: Schema.String,
  updates: UpdateTransactionBody,
});
export type BulkUpdateItemInput = Wire<typeof BulkUpdateItemInput>;

/**
 * The endpoint accepts two shapes: the current `{items}` and the legacy
 * `{ids, updates}`. A union type on the `@Body()` gave the global
 * ValidationPipe an `Object` metatype and turned validation off entirely, so
 * both shapes are modelled here as optional fields and the handler picks one.
 */
export const BulkUpdateRequestBody = Schema.Struct({
  items: optionalNullable(Schema.Array(BulkUpdateItemInput)),
  ids: optionalNullable(Schema.Array(Schema.String)),
  updates: optionalNullable(UpdateTransactionBody),
});
export type BulkUpdateRequestBody = Wire<typeof BulkUpdateRequestBody>;

/**
 * `POST /transactions/bulk-delete`. A longer selection (the statement edit
 * page) is sent in several requests.
 */
export const BulkDeleteTransactionsBody = Schema.Struct({
  ids: Schema.Array(Schema.String.check(Schema.isUUID())).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(1000),
  ),
});
export type BulkDeleteTransactionsBody = Wire<typeof BulkDeleteTransactionsBody>;

/**
 * Inline structural types on a `@Body()` give the global ValidationPipe an
 * `Object` metatype, which makes it a no-op — these ids reached the service
 * unchecked.
 */
export const DuplicateGroupInput = Schema.Struct({
  masterId: Schema.String.check(Schema.isUUID()),
  duplicateIds: Schema.Array(Schema.String.check(Schema.isUUID())).check(Schema.isMinLength(1)),
});
export type DuplicateGroupInput = Wire<typeof DuplicateGroupInput>;

export const MarkDuplicatesBody = Schema.Struct({
  groups: Schema.Array(DuplicateGroupInput).check(Schema.isMinLength(1)),
});
export type MarkDuplicatesBody = Wire<typeof MarkDuplicatesBody>;

export const MergeDuplicatesBody = Schema.Struct({
  transactionIds: Schema.Array(Schema.String.check(Schema.isUUID())).check(Schema.isMinLength(1)),
});
export type MergeDuplicatesBody = Wire<typeof MergeDuplicatesBody>;

export const DetectTransfersBody = Schema.Struct({
  /** Limit the run to the rows of one statement; omitted means the whole workspace. */
  statementId: optionalNullable(Schema.String.check(Schema.isUUID())),
});
export type DetectTransfersBody = Wire<typeof DetectTransfersBody>;

export const LinkTransferBody = Schema.Struct({
  /** The other leg of the transfer. */
  otherId: Schema.String.check(Schema.isUUID()),
  /** Also book what the transfer lost (sent minus received, same currency) as a fee row. */
  bookFee: Schema.optional(Schema.Boolean),
});
export type LinkTransferBody = Wire<typeof LinkTransferBody>;

/**
 * `POST /transactions/:id/transfer-to-account`: the row moved money to (or
 * from) another of the user's accounts. Its other leg there is linked, or
 * booked when the account has none (cash taken out at an ATM).
 */
export const TransferToAccountBody = Schema.Struct({
  walletId: Schema.String.check(Schema.isUUID()),
});
export type TransferToAccountBody = Wire<typeof TransferToAccountBody>;

export const LinkReimbursementBody = Schema.Struct({
  /** The expense this incoming transaction pays back. */
  expenseId: Schema.String.check(Schema.isUUID()),
});
export type LinkReimbursementBody = Wire<typeof LinkReimbursementBody>;

export const SetTransactionTagsBody = Schema.Struct({
  /** The complete desired tag set for the transaction; an empty array clears it. */
  tagIds: Schema.Array(Schema.String.check(Schema.isUUID())).check(Schema.isMaxLength(50)),
});
export type SetTransactionTagsBody = Wire<typeof SetTransactionTagsBody>;

/**
 * `POST /transactions/bulk-annotate`: adds tags and/or a comment to the ticked
 * rows of a list. Additive only: tags a row has stay, and the comment goes
 * after the one it already carries. The caps match the single-row routes
 * (50 tags, a 1000-character comment) and the Review approve batch (500 rows).
 */
export const BulkAnnotateTransactionsBody = Schema.Struct({
  ids: Schema.Array(Schema.String.check(Schema.isUUID())).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(500),
  ),
  addTagIds: optionalNullable(
    Schema.Array(Schema.String.check(Schema.isUUID())).check(Schema.isMaxLength(50)),
  ),
  note: optionalNullable(Schema.String.check(Schema.isMaxLength(1000))),
}).check(
  Schema.makeFilter(body =>
    (body.addTagIds?.length ?? 0) > 0 || (body.note?.trim() ?? '') !== ''
      ? undefined
      : 'addTagIds or note is required',
  ),
);
export type BulkAnnotateTransactionsBody = Wire<typeof BulkAnnotateTransactionsBody>;

const Uuid = Schema.String.check(Schema.isUUID());

/** Uuids in a query string: repeated keys or comma-separated. */
const UuidListInput = StringListInput.pipe(
  Schema.decodeTo(Schema.Array(Uuid).check(Schema.isMaxLength(100))),
);

/** An amount bound in a query string: zero or more. */
const AmountBound = NumericInput.check(Schema.isGreaterThanOrEqualTo(0));

/** `/transactions/:id…`: a transaction's uuid. */
export const TransactionParams = Schema.Struct({ id: Uuid });
export type TransactionParams = Wire<typeof TransactionParams>;

/** `/transactions/attachments/:attachmentId…`. */
export const TransactionAttachmentParams = Schema.Struct({ attachmentId: Uuid });
export type TransactionAttachmentParams = Wire<typeof TransactionAttachmentParams>;

/** `/transactions/:id/history/:eventId/undo`. */
export const TransactionHistoryEventParams = Schema.Struct({ id: Uuid, eventId: Uuid });
export type TransactionHistoryEventParams = Wire<typeof TransactionHistoryEventParams>;

/**
 * `GET /transactions`. Snake and camel spellings of the same filter both stay
 * accepted; the snake one wins when both are sent.
 */
export const TransactionListQuery = Schema.Struct({
  statement_id: Schema.optional(Uuid),
  statementId: Schema.optional(Uuid),
  date_from: Schema.optional(IsoDateString),
  startDate: Schema.optional(IsoDateString),
  date_to: Schema.optional(IsoDateString),
  endDate: Schema.optional(IsoDateString),
  type: Schema.optional(Schema.Literals(['income', 'expense', 'transfer'])),
  category_id: Schema.optional(Uuid),
  categoryId: Schema.optional(Uuid),
  /** `1` widens the category filter to its subcategories, at any depth. */
  subcategories: Schema.optional(Schema.Literals(['0', '1'])),
  page: Schema.optional(PageInput),
  limit: Schema.optional(PageInput),
  currency: Schema.optional(Schema.String),
  convert_to: Schema.optional(Schema.String),
  /** `me`, `shared` or a membership id. */
  owner: Schema.optional(Schema.Union([Schema.Literals(['me', 'shared']), Uuid])),
  /** `1` adds each row's running wallet balance. */
  running_balance: Schema.optional(Schema.Literals(['0', '1'])),
  /** Only the rows of this account. */
  walletId: Schema.optional(Uuid),
  /** Only the rows of this payee. */
  payeeId: Schema.optional(Uuid),
  /** Only the rows carrying this tag, their own or their statement's or receipt's. */
  tagId: Schema.optional(Uuid),
  /** Only the rows paid this way. */
  paymentType: Schema.optional(PaymentType),
  /** Text in the payee, the counterparty, the purpose or the comment, any case. */
  q: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
  /** The row's amount, as an absolute value in its own currency, at least this. */
  amountMin: Schema.optional(AmountBound),
  /** The row's amount, as an absolute value in its own currency, at most this. */
  amountMax: Schema.optional(AmountBound),
  /** Rows carrying any of these tags: their own, their statement's or a receipt's. */
  tagIds: Schema.optional(UuidListInput),
  /** Rows in any of these categories (exactly these, not their subcategories). */
  categoryIds: Schema.optional(UuidListInput),
  /** `true`: only rows still waiting for a category (none, or the Uncategorized fallback). */
  uncategorized: Schema.optional(BooleanInput),
  /** `true`: only rows carrying no tag at all. */
  untagged: Schema.optional(BooleanInput),
  /** `true`: only rows without a payee. */
  noPayee: Schema.optional(BooleanInput),
  /** Only one side, as income and spending are counted: a refund is on the spending side. */
  side: Schema.optional(Schema.Literals(['income', 'expense'])),
});
export type TransactionListQuery = Wire<typeof TransactionListQuery>;

/** `GET /transactions/duplicates/detect`. */
export const DuplicateDetectQuery = Schema.Struct({
  statement_id: Schema.optional(Uuid),
  /** Similarity a pair needs, 0 to 1 (default 0.85). */
  threshold: Schema.optional(
    NumericInput.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  ),
});
export type DuplicateDetectQuery = Wire<typeof DuplicateDetectQuery>;

/** `GET /transactions/totals`: the list's filters, or `ids` (comma-separated, at most 500) for a selection. */
export const TransactionTotalsQuery = Schema.Struct({
  ...TransactionListQuery.fields,
  ids: Schema.optional(
    Schema.String.check(
      Schema.isPattern(/^[0-9a-f-]{36}(,[0-9a-f-]{36}){0,499}$/i, {
        message: 'Expected up to 500 comma-separated ids',
      }),
    ),
  ),
});
export type TransactionTotalsQuery = Wire<typeof TransactionTotalsQuery>;
