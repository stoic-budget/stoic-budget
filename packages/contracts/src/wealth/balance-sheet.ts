import * as Schema from 'effect/Schema';
import { DateOnly, MissingRate, type Wire } from '../common/wire';

export const BalanceAccountType = Schema.Literals(['asset', 'liability', 'equity']);
export type BalanceAccountType = Wire<typeof BalanceAccountType>;

interface BalanceAccountNodeShape {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly nameEn: string | null;
  readonly nameKk: string | null;
  readonly accountType: BalanceAccountType;
  readonly isEditable: boolean;
  readonly isAutoComputed: boolean;
  readonly isExpandable: boolean;
  readonly amount: number | null;
  readonly entered: { readonly amount: number; readonly currency: string } | null;
  readonly children: ReadonlyArray<BalanceAccountNodeShape>;
  readonly position: number;
}

/** A line of the balance sheet with the lines nested under it. */
export const BalanceAccountNode: Schema.Codec<BalanceAccountNodeShape> = Schema.Struct({
  id: Schema.String,
  code: Schema.String,
  name: Schema.String,
  nameEn: Schema.NullOr(Schema.String),
  nameKk: Schema.NullOr(Schema.String),
  accountType: BalanceAccountType,
  isEditable: Schema.Boolean,
  isAutoComputed: Schema.Boolean,
  isExpandable: Schema.Boolean,
  /** Null while a currency in the line has no rate (see `missingRates`). */
  amount: Schema.NullOr(Schema.Number),
  /** A typed line with no rate: the stored value, in the currency it was typed in. */
  entered: Schema.NullOr(Schema.Struct({ amount: Schema.Number, currency: Schema.String })),
  children: Schema.Array(Schema.suspend(() => BalanceAccountNode)),
  position: Schema.Number,
});
export type BalanceAccountNode = Wire<typeof BalanceAccountNode>;

const BalanceSide = Schema.Struct({
  /** Null while a currency has no rate at all (see `missingRates`). */
  total: Schema.NullOr(Schema.Number),
  sections: Schema.Array(BalanceAccountNode),
});

/** `GET /reports/balance/sheet`. */
export const BalanceSheetResponse = Schema.Struct({
  date: DateOnly,
  currency: Schema.String,
  assets: BalanceSide,
  liabilities: BalanceSide,
  difference: Schema.NullOr(Schema.Number),
  isBalanced: Schema.Boolean,
  /** Currencies left out of the totals because no rate to `currency` was found. */
  missingRates: Schema.Array(Schema.String),
  /** Those that blank a total, each with the first day a rate is missing from. */
  missing: Schema.Array(MissingRate),
  /** True when this household sheet is still laid out as a company's. */
  personalLayoutAvailable: Schema.Boolean,
  /** Whose books these are: a household's difference is its net worth, not an error. */
  profile: Schema.Literals(['home', 'business']),
});
export type BalanceSheetResponse = Wire<typeof BalanceSheetResponse>;

/** `GET /reports/balance/accounts`: the sheet's lines without its totals. */
export const BalanceAccountsTree = Schema.Struct({
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  assets: Schema.Array(BalanceAccountNode),
  liabilities: Schema.Array(BalanceAccountNode),
  date: DateOnly,
});
export type BalanceAccountsTree = Wire<typeof BalanceAccountsTree>;

/** `PUT /reports/balance/snapshot`: the amount stored for a line on a day. */
export const BalanceSnapshotSaved = Schema.Struct({
  accountId: Schema.String,
  snapshotDate: DateOnly,
  amount: Schema.Number,
  currency: Schema.String,
});
export type BalanceSnapshotSaved = Wire<typeof BalanceSnapshotSaved>;

/** `POST /reports/balance/accounts`: a custom line under an expandable section. */
export const BalanceAccountCreated = Schema.Struct({
  id: Schema.String,
  code: Schema.String,
  name: Schema.String,
  nameEn: Schema.NullOr(Schema.String),
  nameKk: Schema.NullOr(Schema.String),
  parentId: Schema.NullOr(Schema.String),
  accountType: BalanceAccountType,
  subType: Schema.Literals([
    'non_current_asset',
    'current_asset',
    'cash',
    'equity',
    'borrowed_capital',
  ]),
  position: Schema.Number,
});
export type BalanceAccountCreated = Wire<typeof BalanceAccountCreated>;

/** `PATCH /reports/balance/accounts/:id/classification`. */
export const BalanceAccountClassification = Schema.Struct({
  id: Schema.String,
  code: Schema.String,
  capitalRole: Schema.NullOr(Schema.Literals(['income', 'neutral', 'drain'])),
  riskLevel: Schema.NullOr(Schema.Literals(['low', 'medium', 'high'])),
});
export type BalanceAccountClassification = Wire<typeof BalanceAccountClassification>;

/** One value entered against an account on one day. */
export const BalanceHistoryPoint = Schema.Struct({
  date: DateOnly,
  amount: Schema.Number,
  currency: Schema.String,
});
export type BalanceHistoryPoint = Wire<typeof BalanceHistoryPoint>;

/** `GET /reports/balance/accounts/:id/history`: every value entered, oldest first. */
export const BalanceAccountHistory = Schema.Array(BalanceHistoryPoint);
export type BalanceAccountHistory = Wire<typeof BalanceAccountHistory>;

/** `DELETE /reports/balance/accounts/:id/history/:date`: false when the day held nothing. */
export const BalanceHistoryPointDeleted = Schema.Struct({ deleted: Schema.Boolean });
export type BalanceHistoryPointDeleted = Wire<typeof BalanceHistoryPointDeleted>;

/** `POST /reports/balance/accounts/:id/history`: how many days the file wrote. */
export const BalanceHistoryImported = Schema.Struct({ imported: Schema.Number });
export type BalanceHistoryImported = Wire<typeof BalanceHistoryImported>;

/** `POST /reports/balance/personal-layout`: how many lines moved onto the household chart. */
export const BalancePersonalLayoutApplied = Schema.Struct({ moved: Schema.Number });
export type BalancePersonalLayoutApplied = Wire<typeof BalancePersonalLayoutApplied>;
