import * as Schema from 'effect/Schema';
import {
  DateOnlyInput,
  IsoDateString,
  isAtMostThreeDecimals,
  isAtMostTwoDecimals,
  NumericInput,
  optionalNullable,
} from '../common/requests';
import type { Wire } from '../common/wire';
import { PropertyAttributes, PropertyDebtKind } from '../wealth/properties';

const Uuid = Schema.String.check(Schema.isUUID());

export const UpdateBalanceSnapshotBody = Schema.Struct({
  accountId: Schema.String.check(Schema.isUUID()),
  amount: NumericInput.check(isAtMostThreeDecimals),
  date: optionalNullable(IsoDateString),
  currency: optionalNullable(Schema.String),
});
export type UpdateBalanceSnapshotBody = Wire<typeof UpdateBalanceSnapshotBody>;

export const CreateBalanceAccountBody = Schema.Struct({
  name: Schema.String.check(Schema.isBetweenLength(1, 255)),
  nameEn: optionalNullable(Schema.String.check(Schema.isBetweenLength(1, 255))),
  nameKk: optionalNullable(Schema.String.check(Schema.isBetweenLength(1, 255))),
  parentId: Schema.String.check(Schema.isUUID()),
});
export type CreateBalanceAccountBody = Wire<typeof CreateBalanceAccountBody>;

export const UpdateAccountClassificationBody = Schema.Struct({
  /** Null clears the classification back to "not classified". */
  capitalRole: optionalNullable(Schema.Literals(['income', 'neutral', 'drain'])),
  riskLevel: optionalNullable(Schema.Literals(['low', 'medium', 'high'])),
});
export type UpdateAccountClassificationBody = Wire<typeof UpdateAccountClassificationBody>;

/**
 * `PUT /reports/balance/accounts/:id/property`. A field left out stays as it
 * is, null clears it. Attributes must be those of the line's kind, and a
 * depreciation rate is for vehicles only.
 */
export const UpdatePropertyBody = Schema.Struct({
  attributes: optionalNullable(PropertyAttributes),
  debt: optionalNullable(Schema.Struct({ kind: PropertyDebtKind, id: Uuid })),
  depreciationRate: optionalNullable(
    Schema.Finite.check(
      Schema.isGreaterThan(0),
      Schema.isLessThanOrEqualTo(100),
      isAtMostTwoDecimals,
    ),
  ),
});
export type UpdatePropertyBody = Wire<typeof UpdatePropertyBody>;

export const BalanceAccountParams = Schema.Struct({ id: Uuid });
export type BalanceAccountParams = Wire<typeof BalanceAccountParams>;

/** `DELETE /reports/balance/accounts/:id/history/:date`. */
export const BalanceHistoryPointParams = Schema.Struct({ id: Uuid, date: DateOnlyInput });
export type BalanceHistoryPointParams = Wire<typeof BalanceHistoryPointParams>;
