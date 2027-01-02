import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';
import {
  BooleanInput,
  DateOnlyInput,
  isWithinAmountLimit,
  NumericInput,
  optionalNullable,
  PageInput,
} from '../common/requests';
import type { Wire } from '../common/wire';

/**
 * Where the phone was when the receipt was photographed. Sent as multipart
 * fields next to the file, hence the Number coercion.
 */
export const CaptureLocationFieldsInput = Schema.Struct({
  latitude: optionalNullable(
    NumericInput.check(Schema.isGreaterThanOrEqualTo(-90), Schema.isLessThanOrEqualTo(90)),
  ),
  longitude: optionalNullable(
    NumericInput.check(Schema.isGreaterThanOrEqualTo(-180), Schema.isLessThanOrEqualTo(180)),
  ),
  accuracy: optionalNullable(
    NumericInput.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(100000)),
  ),
});
export type CaptureLocationFieldsInput = Wire<typeof CaptureLocationFieldsInput>;

export const UploadReceiptBody = CaptureLocationFieldsInput.mapFields(
  Struct.assign({
    language: optionalNullable(Schema.String),
  }),
);
export type UploadReceiptBody = Wire<typeof UploadReceiptBody>;

/** A GPS fix taken after the receipt was photographed without one. */
export const PlaceSuggestionsBody = Schema.Struct({
  statementId: Schema.String.check(Schema.isUUID()),
  latitude: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(-90), Schema.isLessThanOrEqualTo(90)),
  longitude: Schema.Finite.check(
    Schema.isGreaterThanOrEqualTo(-180),
    Schema.isLessThanOrEqualTo(180),
  ),
  accuracy: optionalNullable(
    Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(100000)),
  ),
});
export type PlaceSuggestionsBody = Wire<typeof PlaceSuggestionsBody>;

/** The OpenStreetMap place the user picked from the list of places nearby. */
export const ReceiptPlaceInput = Schema.Struct({
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  category: optionalNullable(Schema.String.check(Schema.isMaxLength(64))),
  osmType: Schema.Literals(['node', 'way', 'relation']),
  osmId: Schema.String.check(Schema.isPattern(/^\d{1,20}$/)),
});
export type ReceiptPlaceInput = Wire<typeof ReceiptPlaceInput>;

export const UpdateReceiptLocationBody = Schema.Struct({
  latitude: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(-90), Schema.isLessThanOrEqualTo(90)),
  longitude: Schema.Finite.check(
    Schema.isGreaterThanOrEqualTo(-180),
    Schema.isLessThanOrEqualTo(180),
  ),
  place: optionalNullable(ReceiptPlaceInput),
});
export type UpdateReceiptLocationBody = Wire<typeof UpdateReceiptLocationBody>;

/**
 * The parsed fields the receipt forms edit. The rest of `parsedData` (where a
 * category came from, validation issues, the e-invoice summary, a line's
 * booked category) is the server's, so an unknown key is a 400, not a merge.
 */
export const ReceiptParsedDataInput = Schema.Struct({
  vendor: optionalNullable(Schema.String),
  // Only the column's ceiling on these figures (#1725): autosave sends every one back, read by OCR
  // or not. The service checks those that change against the receipt's currency.
  amount: optionalNullable(Schema.Finite.check(isWithinAmountLimit)),
  currency: optionalNullable(Schema.String),
  date: optionalNullable(Schema.String),
  tax: optionalNullable(Schema.Finite.check(isWithinAmountLimit)),
  paymentMethod: optionalNullable(Schema.String),
  transactionType: optionalNullable(Schema.Literals(['income', 'expense', 'transfer', 'unknown'])),
  category: optionalNullable(Schema.String),
  categoryId: optionalNullable(Schema.String.check(Schema.isUUID())),
  lineItems: optionalNullable(
    Schema.Array(
      Schema.Struct({
        description: Schema.String,
        // A line whose amount the form could not read arrives as null (JSON has no NaN).
        amount: Schema.NullOr(Schema.Finite.check(isWithinAmountLimit)),
      }),
    ),
  ),
  /** "Date is right" on a date that reads both ways: that date (YYYY-MM-DD). */
  dateOrderConfirmed: optionalNullable(DateOnlyInput),
});
export type ReceiptParsedDataInput = Wire<typeof ReceiptParsedDataInput>;

export const UpdateReceiptBody = Schema.Struct({
  status: optionalNullable(
    Schema.Literals([
      'new',
      'parsed',
      'needs_review',
      'draft',
      'reviewed',
      'approved',
      'rejected',
      'failed',
    ]),
  ),
  parsedData: optionalNullable(ReceiptParsedDataInput),
});
export type UpdateReceiptBody = Wire<typeof UpdateReceiptBody>;

export const UpdateReceiptStageBody = Schema.Struct({
  receiptIds: Schema.Array(Schema.String.check(Schema.isUUID())).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(500),
  ),
  stage: Schema.Literals(['submit', 'approve', 'pay']),
});
export type UpdateReceiptStageBody = Wire<typeof UpdateReceiptStageBody>;

export const ApproveReceiptBody = Schema.Struct({
  /**
   * The bank row to attach the receipt to. Omitted: the stored suggestion is
   * used when there is one. `null`: book a new transaction regardless.
   */
  transactionId: optionalNullable(Schema.String.check(Schema.isUUID())),
});
export type ApproveReceiptBody = Wire<typeof ApproveReceiptBody>;

export const BulkApproveBody = Schema.Struct({
  receiptIds: Schema.Array(Schema.String.check(Schema.isUUID())),
  categoryId: optionalNullable(Schema.String.check(Schema.isUUID())),
});
export type BulkApproveBody = Wire<typeof BulkApproveBody>;

/** `POST /receipts/:id/split`: the preview as the user corrected it. */
export const ApplyReceiptSplitBody = Schema.Struct({
  /**
   * The receipt's lines with the category the user settled on: the same lines,
   * only the categories may differ. Without it the suggestion is applied as is.
   */
  items: optionalNullable(
    Schema.Array(
      Schema.Struct({
        description: Schema.String,
        amount: Schema.Finite.check(isWithinAmountLimit),
        categoryId: optionalNullable(Schema.String.check(Schema.isUUID())),
      }),
    ),
  ),
});
export type ApplyReceiptSplitBody = Wire<typeof ApplyReceiptSplitBody>;

/** A rate picked by hand for the receipt's transaction; null hands it back to the rules. */
export const SetReceiptTaxBody = Schema.Struct({
  taxRateId: Schema.NullOr(Schema.String.check(Schema.isUUID())),
});
export type SetReceiptTaxBody = Wire<typeof SetReceiptTaxBody>;

export const SetReceiptTagsBody = Schema.Struct({
  /** The complete desired tag set for the receipt; an empty array clears it. */
  tagIds: Schema.Array(Schema.String.check(Schema.isUUID())).check(Schema.isMaxLength(50)),
});
export type SetReceiptTagsBody = Wire<typeof SetReceiptTagsBody>;

const Uuid = Schema.String.check(Schema.isUUID());

/** `/receipts/:id/...`. */
export const ReceiptParams = Schema.Struct({ id: Uuid });
export type ReceiptParams = Wire<typeof ReceiptParams>;

/**
 * `DELETE /receipts/:id`: for a receipt approved before the app kept whether
 * approval booked its expense, `withExpense=true` deletes that expense too.
 */
export const ReceiptDeleteQuery = Schema.Struct({ withExpense: Schema.optional(BooleanInput) });
export type ReceiptDeleteQuery = Wire<typeof ReceiptDeleteQuery>;

/** `GET /receipts/:id/thumbnail`: the width in pixels, clamped by the server. */
export const ReceiptThumbnailQuery = Schema.Struct({ width: Schema.optional(NumericInput) });
export type ReceiptThumbnailQuery = Wire<typeof ReceiptThumbnailQuery>;

/** `GET /receipts/trash`: at most 100 are answered; 50 when absent. */
export const ReceiptTrashQuery = Schema.Struct({
  limit: Schema.optional(PageInput),
  offset: Schema.optional(NumericInput.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0))),
});
export type ReceiptTrashQuery = Wire<typeof ReceiptTrashQuery>;

/** `GET /receipts/documents`: receipts as the Documents list and analytics read them. */
export const ReceiptDocumentsQuery = Schema.Struct({
  status: Schema.optional(
    Schema.Literals([
      'new',
      'parsed',
      'needs_review',
      'draft',
      'reviewed',
      'approved',
      'rejected',
      'failed',
    ]),
  ),
  /** At most 100 are answered; 50 when absent. */
  limit: Schema.optional(PageInput),
  offset: Schema.optional(NumericInput.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0))),
  includeInvalid: Schema.optional(BooleanInput),
  hasAmount: Schema.optional(BooleanInput),
  /**
   * A category id, or `uncategorized` for receipts without one; `none` too, as the
   * documents list sends it for a chart's "no category" band.
   */
  categoryId: Schema.optional(Schema.Union([Uuid, Schema.Literals(['uncategorized', 'none'])])),
  /** As in `StatementsQuery`: a chart's merchant, matched on the receipt's expense. */
  merchant: Schema.optional(Schema.String),
  /** With `categoryId` or `merchant`: only receipts whose expense is dated in this window. */
  transactionsFrom: Schema.optional(DateOnlyInput),
  transactionsTo: Schema.optional(DateOnlyInput),
  includeLinkedScans: Schema.optional(BooleanInput),
  /** `true`: only receipts whose payment belongs to a subscription. */
  subscription: Schema.optional(BooleanInput),
  stage: Schema.optional(Schema.Literals(['submit', 'approve', 'pay'])),
});
export type ReceiptDocumentsQuery = Wire<typeof ReceiptDocumentsQuery>;
