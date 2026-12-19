import * as Schema from 'effect/Schema';
import type { Wire } from '../common/wire';

/** `PUT /owed-to-me/transactions/:id`: someone owes for this expense, all of it or part. */
export const SetOwedBody = Schema.Struct({
  /** At least one character that is not a space. */
  person: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(120)),
  /** A cent at least: anything smaller rounds to nothing. */
  amount: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0.01)),
});
export type SetOwedBody = Wire<typeof SetOwedBody>;
