import * as Schema from 'effect/Schema';
import { Timestamp, type Wire } from '../common/wire';

/**
 * Why an expense did not come back with its receipt (each is an error code the
 * app translates):
 * - `RECEIPT_EXPENSE_EXPIRED`: the history entry that holds the deleted row is gone (kept a year);
 * - `RECEIPT_EXPENSE_PERIOD_FILED`: its date is in a period already filed, and it would change the books of that return;
 * - `RECEIPT_EXPENSE_UNDO_REFUSED`: the undo was refused (a category, account or statement it needs is gone, or its transfer partner).
 */
export const ReceiptExpenseRefusal = Schema.Literals([
  'RECEIPT_EXPENSE_EXPIRED',
  'RECEIPT_EXPENSE_PERIOD_FILED',
  'RECEIPT_EXPENSE_UNDO_REFUSED',
]);
export type ReceiptExpenseRefusal = Wire<typeof ReceiptExpenseRefusal>;

/** `POST /receipts/:id/restore`: the receipt is back; each expense it took with it is listed. */
export const ReceiptRestoreResult = Schema.Struct({
  id: Schema.String,
  /** The scan's statement came back from the trash with the receipt. */
  statementRestored: Schema.Boolean,
  /** The row the receipt points at again, when one came back. */
  transactionId: Schema.NullOr(Schema.String),
  /**
   * One entry per expense the delete took. `restored`: put back now.
   * `already_back`: it was undone from the activity log meanwhile.
   * `already_undone`: it was undone before and deleted again on purpose: it stays deleted.
   * `not_restored`: it stays deleted, with `reason`.
   * `possibleDuplicateOf`: a restored expense has a counting row with the same date,
   * amount, currency and payee (say, re-entered by hand): the other row's id.
   */
  expenses: Schema.Array(
    Schema.Struct({
      auditEventId: Schema.String,
      /** Unknown when its history entry has expired. */
      transactionId: Schema.NullOr(Schema.String),
      status: Schema.Literals(['restored', 'already_back', 'already_undone', 'not_restored']),
      reason: Schema.optional(ReceiptExpenseRefusal),
      possibleDuplicateOf: Schema.optional(Schema.String),
    }),
  ),
});
export type ReceiptRestoreResult = Wire<typeof ReceiptRestoreResult>;

/** A row of the receipt trash. */
const ReceiptTrashRow = Schema.Struct({
  id: Schema.String,
  subject: Schema.String,
  sender: Schema.String,
  source: Schema.Literals(['upload', 'telegram', 'scan', 'imap', 'peppol']),
  vendor: Schema.NullOr(Schema.String),
  amount: Schema.NullOr(Schema.Number),
  currency: Schema.NullOr(Schema.String),
  /** The purchase date as read from the receipt (`YYYY-MM-DD`). */
  date: Schema.NullOr(Schema.String),
  receivedAt: Timestamp,
  deletedAt: Timestamp,
  /** When the nightly purge deletes it for good (the delete time plus the server's trash days). */
  purgesAt: Timestamp,
  /** Its delete took an expense, which a restore tries to put back (it may be refused). */
  hadExpense: Schema.Boolean,
});

/** `GET /receipts/trash`: trashed receipts, most recently deleted first. */
export const ReceiptTrashPage = Schema.Struct({
  receipts: Schema.Array(ReceiptTrashRow),
  total: Schema.Number,
  limit: Schema.Number,
  offset: Schema.Number,
});
export type ReceiptTrashPage = Wire<typeof ReceiptTrashPage>;

/** `DELETE /receipts/trash`: the trash emptied, how many receipts went for good. */
export const ReceiptTrashEmptied = Schema.Struct({ purged: Schema.Number });
export type ReceiptTrashEmptied = Wire<typeof ReceiptTrashEmptied>;
