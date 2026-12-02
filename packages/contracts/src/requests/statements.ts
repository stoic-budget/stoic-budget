import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';
import {
  BooleanInput,
  IsoDateString,
  isAtMostThreeDecimals,
  NumericInput,
  optionalNullable,
  StringListInput,
} from '../common/requests';
import type { Wire } from '../common/wire';
import { CaptureLocationFieldsInput } from './receipts';

export const UploadStatementBody = Schema.Struct({
  walletId: optionalNullable(Schema.String.check(Schema.isUUID())),
  branchId: optionalNullable(Schema.String.check(Schema.isUUID())),
  allowDuplicates: optionalNullable(BooleanInput),
  requireManualCategorySelection: optionalNullable(BooleanInput),
});
export type UploadStatementBody = Wire<typeof UploadStatementBody>;

export const CreateManualExpenseBody = Schema.Struct({
  amount: Schema.String.check(Schema.isMinLength(1)),
  currency: optionalNullable(Schema.String),
  merchant: Schema.String.check(Schema.isMinLength(1)),
  description: optionalNullable(Schema.String),
  categoryId: Schema.String.check(Schema.isMinLength(1)),
  taxRateId: optionalNullable(Schema.String),
  date: IsoDateString,
  allowDuplicates: optionalNullable(BooleanInput),
  /** The account the money left; empty keeps the expense off every account. */
  walletId: optionalNullable(Schema.String.check(Schema.isUUID())),
});
export type CreateManualExpenseBody = Wire<typeof CreateManualExpenseBody>;

export const UploadReceiptScanBody = CaptureLocationFieldsInput.mapFields(
  Struct.assign({
    language: optionalNullable(Schema.String),
  }),
);
export type UploadReceiptScanBody = Wire<typeof UploadReceiptScanBody>;

export const UpdateStatementStageBody = Schema.Struct({
  statementIds: Schema.Array(Schema.String.check(Schema.isUUID())).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(500),
  ),
  stage: Schema.Literals(['submit', 'approve', 'pay']),
});
export type UpdateStatementStageBody = Wire<typeof UpdateStatementStageBody>;

export const UpdateStatementBody = Schema.Struct({
  balanceStart: optionalNullable(NumericInput),
  balanceEnd: optionalNullable(NumericInput),
  statementDateFrom: optionalNullable(IsoDateString),
  statementDateTo: optionalNullable(IsoDateString),
});
export type UpdateStatementBody = Wire<typeof UpdateStatementBody>;

export const ConvertDroppedSampleTransactionInput = Schema.Struct({
  transactionDate: IsoDateString,
  debit: optionalNullable(NumericInput.check(Schema.isGreaterThanOrEqualTo(0.01))),
  credit: optionalNullable(NumericInput.check(Schema.isGreaterThanOrEqualTo(0.01))),
  counterpartyName: optionalNullable(Schema.String),
  paymentPurpose: optionalNullable(Schema.String),
  currency: optionalNullable(Schema.String),
  documentNumber: optionalNullable(Schema.String),
  counterpartyBin: optionalNullable(Schema.String),
  counterpartyAccount: optionalNullable(Schema.String),
  counterpartyBank: optionalNullable(Schema.String),
  article: optionalNullable(Schema.String),
  comments: optionalNullable(Schema.String),
  categoryId: optionalNullable(Schema.String.check(Schema.isUUID())),
  branchId: optionalNullable(Schema.String.check(Schema.isUUID())),
  walletId: optionalNullable(Schema.String.check(Schema.isUUID())),
});
export type ConvertDroppedSampleTransactionInput = Wire<
  typeof ConvertDroppedSampleTransactionInput
>;

export const ConvertDroppedSampleBody = Schema.Struct({
  index: NumericInput.check(Schema.isGreaterThanOrEqualTo(0)),
  warning: optionalNullable(Schema.String),
  transaction: ConvertDroppedSampleTransactionInput,
});
export type ConvertDroppedSampleBody = Wire<typeof ConvertDroppedSampleBody>;

/** `/statements/:id/...`, also its import preview and commit. */
export const StatementParams = Schema.Struct({ id: Schema.String.check(Schema.isUUID()) });
export type StatementParams = Wire<typeof StatementParams>;

/** `POST /statements/:id/rows`: a row the reading missed, added by hand. */
export const AddStatementRowBody = Schema.Struct({
  transactionDate: IsoDateString,
  counterpartyName: Schema.String.check(Schema.isMinLength(1)),
  paymentPurpose: optionalNullable(Schema.String),
  /** Signed: below zero is money out, above zero money in. */
  amount: Schema.Finite.check(
    isAtMostThreeDecimals,
    Schema.makeFilter<number>(value => (value !== 0 ? undefined : 'Expected an amount')),
  ),
});
export type AddStatementRowBody = Wire<typeof AddStatementRowBody>;

/** `GET /statements/:id/thumbnail`: the width in pixels, clamped by the server. */
export const StatementThumbnailQuery = Schema.Struct({ width: Schema.optional(NumericInput) });
export type StatementThumbnailQuery = Wire<typeof StatementThumbnailQuery>;

/** `DELETE /statements/:id`: `permanent=true` deletes instead of moving to the trash. */
export const DeleteStatementQuery = Schema.Struct({ permanent: Schema.optional(BooleanInput) });
export type DeleteStatementQuery = Wire<typeof DeleteStatementQuery>;

/**
 * `GET /statements/:id/copies`: `with` names the other statements going to the
 * trash with it, whose copies count nowhere either.
 */
export const StatementCopiesQuery = Schema.Struct({
  with: Schema.optional(
    StringListInput.pipe(
      Schema.decodeTo(
        Schema.Array(Schema.String.check(Schema.isUUID())).check(Schema.isMaxLength(100)),
      ),
    ),
  ),
});
export type StatementCopiesQuery = Wire<typeof StatementCopiesQuery>;

/**
 * `POST /statements/:id/reprocess`: `merge` (default) keeps the user's edits;
 * `decimalMark` is the answer for a three-decimal table whose figures left it
 * open, kept with the statement for every later re-read.
 */
export const ReprocessStatementQuery = Schema.Struct({
  mode: Schema.optional(Schema.Literals(['merge', 'replace'])),
  decimalMark: Schema.optional(Schema.Literals(['.', ','])),
});
export type ReprocessStatementQuery = Wire<typeof ReprocessStatementQuery>;
