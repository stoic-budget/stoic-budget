import * as Schema from 'effect/Schema';
import { optionalNullable } from '../common/requests';
import type { Wire } from '../common/wire';

const Icon = Schema.String.check(Schema.isMaxLength(120));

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
