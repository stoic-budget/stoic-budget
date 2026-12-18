import * as Schema from 'effect/Schema';
import { IsoDateString, optionalNullable } from '../common/requests';
import type { Wire } from '../common/wire';

const Uuid = Schema.String.check(Schema.isUUID());

export const CreateGoalBody = Schema.Struct({
  name: Schema.String.check(Schema.isBetweenLength(1, 150)),
  targetAmount: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0.01)),
  currency: optionalNullable(Schema.String),
  targetDate: optionalNullable(IsoDateString),
  /** An account of the workspace whose balance becomes the goal's progress. */
  walletId: optionalNullable(Uuid),
});
export type CreateGoalBody = Wire<typeof CreateGoalBody>;

/**
 * Exactly one of these is sent. Which one is which kind of cover is checked in
 * the service, where the "one or the other" rule can be stated in one place
 * instead of as a pair of conditional decorators.
 */
export const SetGoalCoverBody = Schema.Struct({
  /** A bundled tile, by id. */
  preset: optionalNullable(
    Schema.Literals([
      'travel',
      'home',
      'car',
      'education',
      'emergency',
      'wedding',
      'retirement',
      'camera',
      'tech',
      'health',
      'gift',
      'pet',
      'sport',
      'renovation',
      'business',
      'investment',
    ]),
  ),
  /**
   * An Openverse image id, as returned by the search. A uuid, which is also
   * what makes it safe to put in the upstream path: it cannot carry a host.
   */
  photoId: optionalNullable(Schema.String.check(Schema.isUUID())),
});
export type SetGoalCoverBody = Wire<typeof SetGoalCoverBody>;

export const UpdateGoalBody = Schema.Struct({
  name: optionalNullable(Schema.String.check(Schema.isBetweenLength(1, 150))),
  targetAmount: optionalNullable(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0.01))),
  currency: optionalNullable(Schema.String),
  /** Explicit null clears the deadline; omitting the field leaves it alone. */
  targetDate: optionalNullable(IsoDateString),
  /** Explicit null stops following the account; omitting the field leaves it alone. */
  walletId: optionalNullable(Uuid),
  /** True marks the goal done (a repeat keeps the first date), false reopens it. */
  completed: optionalNullable(Schema.Boolean),
});
export type UpdateGoalBody = Wire<typeof UpdateGoalBody>;

export const CreateContributionBody = Schema.Struct({
  /** Negative withdraws from the goal — corrections are new rows, not edits. */
  amount: Schema.Finite,
  contributionDate: optionalNullable(IsoDateString),
  note: optionalNullable(Schema.String.check(Schema.isBetweenLength(1, 200))),
});
export type CreateContributionBody = Wire<typeof CreateContributionBody>;

export const GoalParams = Schema.Struct({ id: Uuid });
export type GoalParams = Wire<typeof GoalParams>;

export const GoalItemParams = Schema.Struct({ id: Uuid, itemId: Uuid });
export type GoalItemParams = Wire<typeof GoalItemParams>;

/**
 * `PUT /transactions/:id/goal`: count a transaction toward a goal, or `null`
 * to stop counting it. Income adds to the goal, an expense takes from it.
 * `goalItemId` marks one of the goal's cost lines paid by it; left out, the
 * line already linked stays.
 */
export const SetTransactionGoalBody = Schema.Struct({
  goalId: Schema.NullOr(Uuid),
  goalItemId: optionalNullable(Uuid),
});
export type SetTransactionGoalBody = Wire<typeof SetTransactionGoalBody>;

export const TransactionGoalParams = Schema.Struct({ id: Uuid });
export type TransactionGoalParams = Wire<typeof TransactionGoalParams>;

export const GoalContributionParams = Schema.Struct({ id: Uuid, contributionId: Uuid });
export type GoalContributionParams = Wire<typeof GoalContributionParams>;

/** `GET /goals/covers/preview/:photoId`: an Openverse image id, a uuid. */
export const GoalCoverPreviewParams = Schema.Struct({ photoId: Uuid });
export type GoalCoverPreviewParams = Wire<typeof GoalCoverPreviewParams>;
