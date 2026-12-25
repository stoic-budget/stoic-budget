import * as Schema from 'effect/Schema';
import { DateOnly, MissingRate, type Wire } from '../common/wire';

/**
 * Real estate and vehicles are lines of the balance sheet: the lines under the
 * real estate and the vehicles sections. Which section a line sits in says
 * what kind of thing it is.
 */
export const PropertyKind = Schema.Literals(['real_estate', 'vehicle']);
export type PropertyKind = Wire<typeof PropertyKind>;

const Label = (max: number) => Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const Year = (minimum: number) =>
  Schema.Finite.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(minimum),
    Schema.isLessThanOrEqualTo(2100),
  );

/** What a flat or a house is: its floor area, when it was built, where it is. */
export const RealEstateAttributes = Schema.Struct({
  area: Schema.optional(
    Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(1_000_000)),
  ),
  areaUnit: Schema.optional(Schema.Literals(['m2', 'ft2'])),
  yearBuilt: Schema.optional(Year(1000)),
  address: Schema.optional(Label(200)),
});
export type RealEstateAttributes = Wire<typeof RealEstateAttributes>;

/** What a car is: make, model, year, and how far it has gone. */
export const VehicleAttributes = Schema.Struct({
  make: Schema.optional(Label(60)),
  model: Schema.optional(Label(60)),
  year: Schema.optional(Year(1886)),
  mileage: Schema.optional(
    Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(10_000_000)),
  ),
  mileageUnit: Schema.optional(Schema.Literals(['km', 'mi'])),
});
export type VehicleAttributes = Wire<typeof VehicleAttributes>;

/** Either kind; which one a line takes is decided by its section, and checked against it. */
export const PropertyAttributes = Schema.Union([RealEstateAttributes, VehicleAttributes]);
export type PropertyAttributes = Wire<typeof PropertyAttributes>;

/** A debt a property can be bought with: a loan account, or a debt line of the sheet. */
export const PropertyDebtKind = Schema.Literals(['wallet', 'liability']);
export type PropertyDebtKind = Wire<typeof PropertyDebtKind>;

/**
 * One property or vehicle on the net worth page, as of the window's last day,
 * in the workspace currency. `equity` is a view of what is already counted:
 * the value is on the asset side and the debt on the liability side of net
 * worth, so nothing here is added to the total.
 */
export const PropertyLine = Schema.Struct({
  accountId: Schema.String,
  name: Schema.String,
  kind: PropertyKind,
  /** Null (as `equity` and the debt's amount) while a currency in it has no rate. */
  value: Schema.NullOr(Schema.Number),
  /** True when the value is the last valuation depreciated to this day. */
  estimated: Schema.Boolean,
  /** The day of the last value someone entered; null before the first. */
  valuedOn: Schema.NullOr(DateOnly),
  /** Percent a year, declining balance; vehicles only. */
  depreciationRate: Schema.NullOr(Schema.Number),
  attributes: Schema.NullOr(PropertyAttributes),
  debt: Schema.NullOr(
    Schema.Struct({
      kind: PropertyDebtKind,
      id: Schema.String,
      name: Schema.String,
      /** What is still owed; never below zero. */
      amount: Schema.NullOr(Schema.Number),
      /**
       * Currencies a linked loan's debt had no rate for, which leave `amount` null. A sheet
       * line's gap is one of the total's, named in the response's `missing`.
       */
      missing: Schema.Array(MissingRate),
    }),
  ),
  equity: Schema.NullOr(Schema.Number),
  /** Debt over value, as a fraction; null without a debt or without a value. */
  ltv: Schema.NullOr(Schema.Number),
});
export type PropertyLine = Wire<typeof PropertyLine>;

/** `PUT /reports/balance/accounts/:id/property`: the details as stored. */
export const PropertyDetails = Schema.Struct({
  accountId: Schema.String,
  kind: PropertyKind,
  attributes: Schema.NullOr(PropertyAttributes),
  debt: Schema.NullOr(Schema.Struct({ kind: PropertyDebtKind, id: Schema.String })),
  depreciationRate: Schema.NullOr(Schema.Number),
});
export type PropertyDetails = Wire<typeof PropertyDetails>;

/**
 * `GET /reports/balance/property-debts`: the debts a property can be linked
 * to, each with the property it is already linked to (a debt is linked to at
 * most one).
 */
export const PropertyDebtOptions = Schema.Struct({
  options: Schema.Array(
    Schema.Struct({
      kind: PropertyDebtKind,
      id: Schema.String,
      name: Schema.String,
      linkedTo: Schema.NullOr(Schema.String),
    }),
  ),
});
export type PropertyDebtOptions = Wire<typeof PropertyDebtOptions>;
