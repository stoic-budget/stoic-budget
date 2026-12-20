import * as Schema from 'effect/Schema';
import { IsoDateString, NumericInput, optionalNullable } from '../common/requests';
import type { Wire } from '../common/wire';

const Uuid = Schema.String.check(Schema.isUUID());

/** A window day from 1900 on: an older one is a typo, and rollover would walk back to it. */
const WindowDay = IsoDateString.check(
  Schema.makeFilter<string>(value =>
    value >= '1900' ? undefined : 'Expected a date from 1900 on',
  ),
);

export const CreateBudgetBody = Schema.Struct({
  name: Schema.String,
  categoryId: Schema.String.check(Schema.isUUID()),
  limitAmount: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  periodType: Schema.Literals(['weekly', 'monthly', 'quarterly', 'annual']),
  currency: optionalNullable(Schema.String),
  /** What the unspent part of a period does; omitted means "none". */
  rolloverMode: optionalNullable(Schema.Literals(['none', 'carry', 'refill'])),
  /** The goal this budget serves. Omitted or null leaves it unattached. */
  goalId: optionalNullable(Schema.String.check(Schema.isUUID())),
  /**
   * The window the budget applies in, `YYYY-MM-DD`. Both omitted — the norm —
   * means it runs forever, which is how budgets behaved before these existed.
   */
  startsOn: optionalNullable(WindowDay),
  endsOn: optionalNullable(WindowDay),
});
export type CreateBudgetBody = Wire<typeof CreateBudgetBody>;

export const UpdateBudgetBody = Schema.Struct({
  name: optionalNullable(Schema.String),
  limitAmount: optionalNullable(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))),
  currency: optionalNullable(Schema.String),
  rolloverMode: optionalNullable(Schema.Literals(['none', 'carry', 'refill'])),
  /** Explicit null detaches the budget from its goal; omitting it changes nothing. */
  goalId: optionalNullable(Schema.String.check(Schema.isUUID())),
  /** Explicit null makes the budget open-ended again; omitting it changes nothing. */
  startsOn: optionalNullable(WindowDay),
  endsOn: optionalNullable(WindowDay),
});
export type UpdateBudgetBody = Wire<typeof UpdateBudgetBody>;

export const BudgetParams = Schema.Struct({ id: Uuid });
export type BudgetParams = Wire<typeof BudgetParams>;

/** `POST /budgets/:id/cover`: take `amount` from another budget for the period we are in. */
export const CoverBudgetBody = Schema.Struct({
  fromBudgetId: Uuid,
  amount: Schema.Finite.check(Schema.isGreaterThan(0)),
});
export type CoverBudgetBody = Wire<typeof CoverBudgetBody>;

export const BudgetMoveParams = Schema.Struct({ id: Uuid, moveId: Uuid });
export type BudgetMoveParams = Wire<typeof BudgetMoveParams>;

/** `GET /budgets/impact`: what an expense would do to its budget. */
export const BudgetImpactQuery = Schema.Struct({
  categoryId: Uuid,
  amount: NumericInput.check(Schema.isGreaterThanOrEqualTo(0)),
  currency: Schema.optional(Schema.String),
  date: Schema.optional(IsoDateString),
  /** The account the expense would leave; without one no account is affected. */
  walletId: Schema.optional(Uuid),
});
export type BudgetImpactQuery = Wire<typeof BudgetImpactQuery>;
