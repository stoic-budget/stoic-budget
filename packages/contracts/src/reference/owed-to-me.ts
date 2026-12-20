import * as Schema from 'effect/Schema';
import type { Wire } from '../common/wire';

/** What one person still owes for one expense. */
export const OwedItem = Schema.Struct({
  transactionId: Schema.String,
  person: Schema.String,
  /** The date and payee of the expense that was paid for them. */
  date: Schema.String,
  payee: Schema.String,
  currency: Schema.String,
  /** What was asked back, all or part of the expense. */
  amount: Schema.Number,
  /** What is still open: `amount` less the repayments linked to the expense. */
  open: Schema.Number,
  ageDays: Schema.Number,
  writtenOff: Schema.Boolean,
  /** Still open, not written off, and old enough that nobody is likely to pay it. */
  canWriteOff: Schema.Boolean,
});
export type OwedItem = Wire<typeof OwedItem>;

/** `GET /owed-to-me/transactions/:id`: the row's debt, or null when nobody owes for it. */
export const OwedForTransaction = Schema.Struct({ owed: Schema.NullOr(OwedItem) });
export type OwedForTransaction = Wire<typeof OwedForTransaction>;

const OwedPerson = Schema.Struct({
  person: Schema.String,
  currency: Schema.String,
  open: Schema.Number,
  items: Schema.Array(OwedItem),
});

/**
 * `GET /owed-to-me`: open debts per person and currency, oldest expense
 * first. Written-off debts are left out; closed ones too. A debt
 * older than 90 days offers "Write off" (`canWriteOff`).
 */
export const OwedToMeList = Schema.Struct({
  people: Schema.Array(OwedPerson),
});
export type OwedToMeList = Wire<typeof OwedToMeList>;
