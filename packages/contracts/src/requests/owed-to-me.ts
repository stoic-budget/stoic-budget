import * as Schema from 'effect/Schema';
import type { Wire } from '../common/wire';

/** `PUT /owed-to-me/transactions/:id`: someone owes for this expense, all of it or part. */
export const SetOwedBody = Schema.Struct({
  person: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  amount: Schema.Number.check(Schema.isGreaterThan(0)),
});
export type SetOwedBody = Wire<typeof SetOwedBody>;
