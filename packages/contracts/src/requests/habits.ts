import * as Schema from 'effect/Schema';
import { optionalNullable } from '../common/requests';
import type { Wire } from '../common/wire';

const Icon = Schema.String.check(Schema.isMaxLength(120));

const Month = Schema.String.check(
  Schema.isPattern(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must be YYYY-MM' }),
);

/** `GET /habits`: the month the figures are for; the current one by default. */
export const HabitsQuery = Schema.Struct({ month: Schema.optional(Month) });
export type HabitsQuery = Wire<typeof HabitsQuery>;

/** `POST /habits`: a habit of the viewer's own, from a preset or their own words. */
export const CreateHabitBody = Schema.Struct({
  name: Schema.String.check(Schema.isMaxLength(64)),
  icon: optionalNullable(Icon),
});
export type CreateHabitBody = Wire<typeof CreateHabitBody>;

/** `PATCH /habits/:id`. */
export const UpdateHabitBody = Schema.Struct({
  name: optionalNullable(Schema.String.check(Schema.isMaxLength(64))),
  icon: optionalNullable(Icon),
});
export type UpdateHabitBody = Wire<typeof UpdateHabitBody>;

/** `/habits/:id…`. */
export const HabitParams = Schema.Struct({ id: Schema.String.check(Schema.isUUID()) });
export type HabitParams = Wire<typeof HabitParams>;

/** `DELETE /habits/:id/payees/:payeeId`: stop marking that payee's rows. */
export const HabitPayeeParams = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  payeeId: Schema.String.check(Schema.isUUID()),
});
export type HabitPayeeParams = Wire<typeof HabitPayeeParams>;

/**
 * `POST /habits/:id/payees`: undo "not this payee". The payee and the rows and
 * receipts the forget answered get the habit back, and nothing else does.
 */
export const RestoreHabitPayeeBody = Schema.Struct({
  payeeId: Schema.String.check(Schema.isUUID()),
  transactionIds: Schema.Array(Schema.String.check(Schema.isUUID())).check(
    Schema.isMaxLength(10000),
  ),
  receiptIds: Schema.Array(Schema.String.check(Schema.isUUID())).check(Schema.isMaxLength(10000)),
});
export type RestoreHabitPayeeBody = Wire<typeof RestoreHabitPayeeBody>;
