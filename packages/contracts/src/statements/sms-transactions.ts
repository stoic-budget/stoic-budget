import * as Schema from 'effect/Schema';
import { DateOnlyInput, optionalNullable } from '../common/requests';
import { DateOnly, type Wire } from '../common/wire';

/** How many messages one request may carry; the rest come back as `too_many`. */
export const SMS_BATCH_LIMIT = 20;

/** `POST /statements/sms`: one bank text message or several, a blank line between them. */
export const CreateFromSmsBody = Schema.Struct({
  text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4000)),
  /** The account every message goes to; empty lets each find its account by the card's last digits. */
  walletId: optionalNullable(Schema.String.check(Schema.isUUID())),
  /** The sender's own day: a message that prints no date is booked on it, not on the server's. */
  receivedOn: optionalNullable(DateOnlyInput),
});
export type CreateFromSmsBody = Wire<typeof CreateFromSmsBody>;

/** A message that became a row, waiting in Review. */
export const SmsTransactionCreated = Schema.Struct({
  /** Its place in the request, from 0. */
  index: Schema.Number,
  statementId: Schema.String,
  transactionId: Schema.String,
  amount: Schema.Number,
  currency: Schema.String,
  direction: Schema.Literals(['debit', 'credit']),
  date: DateOnly,
  merchant: Schema.NullOr(Schema.String),
  /** The bank's row for this money was already here: the new row waits in Review as its copy. */
  repeatsBankRow: Schema.Boolean,
  walletId: Schema.NullOr(Schema.String),
  walletName: Schema.NullOr(Schema.String),
  categoryName: Schema.NullOr(Schema.String),
});
export type SmsTransactionCreated = Wire<typeof SmsTransactionCreated>;

/**
 * Why a message made no row: a one-time code, an offer, a payment still to
 * come, a payment that failed, no amount, no word saying which way the money went, a currency its
 * account does not hold, the same message booked before, past the batch limit, or an amount past what
 * its currency is counted exactly in (#1725).
 */
export const SmsSkipReason = Schema.Literals([
  'otp',
  'promo',
  'notice',
  'failed',
  'no_amount',
  'no_direction',
  'wallet_currency',
  'duplicate',
  'too_many',
  'too_large',
]);
export type SmsSkipReason = Wire<typeof SmsSkipReason>;

export const SmsTransactions = Schema.Struct({
  created: Schema.Array(SmsTransactionCreated),
  skipped: Schema.Array(
    Schema.Struct({
      index: Schema.Number,
      reason: SmsSkipReason,
      /** For `duplicate`: the row booked from it before. */
      transactionId: Schema.optional(Schema.String),
    }),
  ),
  /** Set when the `Idempotency-Key` had been seen: the first answer again. */
  cached: Schema.optional(Schema.Boolean),
});
export type SmsTransactions = Wire<typeof SmsTransactions>;
