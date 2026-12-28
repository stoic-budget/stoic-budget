import { amountScaleOf, minorUnitsOf } from '../common/currency-minor-units';

/**
 * Money as whole minor units (tiyin, cents, pence).
 *
 * Tax is the one place in this codebase where floating point is not good
 * enough: `100 * 12 / 112` leaves a tail, and a tail repeated across a
 * quarter's transactions shows up as a mismatch on a filed return. Every
 * calculation therefore runs on integers and converts back only at the edges.
 *
 * There is no decimal library here on purpose. Amounts are `numeric(17,4)` in
 * the database, and a currency carries at most four of them (`minorUnitsOf`),
 * so JavaScript integers are exact well past any amount this system will hold.
 */

/**
 * How many minor units make one major unit of a currency: 100 for the euro,
 * 1000 for the Kuwaiti dinar, 1 for the yen (#1216). A currency left out, or
 * one the table does not know, is a two-decimal one, as before.
 */
export function minorPerMajor(currency?: string | null): number {
  return 10 ** amountScaleOf(currency);
}

/**
 * The largest amount, in major units and either sign, that the money code keeps exactly, by amount
 * scale (`amountScaleOf`, #1725). Two limits meet here:
 * - `toMinor` reads typed text through a double: past 2^45 in hundredths, 2^42 in thousandths and
 *   2^38 in four decimals, a figure can land half a unit off (275,879,867,457.1904 CLF became …1905);
 * - edits and splits round through `roundToDecimals`, which keeps 15 significant digits of the
 *   minor units, so 1,000,000,000,000.001 KWD became 1,000,000,000,000.
 * Each limit is the largest figure under both, to the last minor unit. Hundredths stop at 9
 * trillion, under the 10^13 the `numeric(17,4)` money columns hold. Zero-decimal currencies (JPY)
 * are counted in hundredths.
 */
const MAX_AMOUNT_BY_SCALE: Readonly<Record<number, number>> = {
  2: 9_000_000_000_000,
  3: 999_999_999_999.999,
  4: 99_999_999_999.9999,
};

/**
 * What a request schema lets through before the amount's currency is known: anything the
 * `numeric(17,4)` money columns can hold, below 10^13. A row stored before the limits sends its
 * figure back on every edit and passes; a service then holds a figure that changes to its
 * currency's own limit (`maxAmountFor`).
 */
export const AMOUNT_CEILING = 10_000_000_000_000;

/** Why an amount past its limit is refused: the schemas' and the services' one wording. */
export const AMOUNT_TOO_LARGE = 'The amount is too large';

/** The largest amount, either sign, of this currency that the money code keeps exactly. */
export const maxAmountFor = (currency?: string | null): number =>
  MAX_AMOUNT_BY_SCALE[amountScaleOf(currency)] ?? MAX_AMOUNT_BY_SCALE[4];

/**
 * Rounds half away from zero, which is what money expects.
 *
 * `Math.round` rounds half *up* (-0.5 becomes -0), so a refund of −100.00 would
 * not be the exact mirror of a charge of 100.00. Off-by-a-cent asymmetry
 * between a sale and its refund is exactly the kind of thing that leaves a
 * return failing to reconcile.
 */
export function roundHalfAwayFromZero(value: number): number {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/**
 * Major units -> minor units.
 *
 * Accepts the strings TypeORM hands back for `decimal` columns as well as
 * plain numbers. Anything finer than the currency's minor unit is rounded here
 * rather than silently truncated downstream. Pass the amount's currency: the
 * default is two decimals.
 */
export function toMinor(amount: number | string, currency?: string | null): number {
  const value = typeof amount === 'string' ? Number(amount) : amount;

  if (!Number.isFinite(value)) {
    throw new Error(`Cannot convert ${JSON.stringify(amount)} to minor units`);
  }

  const minor = roundHalfAwayFromZero(value * minorPerMajor(currency));

  // Past this point integer arithmetic stops being exact, so fail loudly
  // rather than quietly returning a number that is nearly right.
  if (!Number.isSafeInteger(minor)) {
    throw new Error(`Amount ${value} is too large to represent exactly in minor units`);
  }

  return minor;
}

/** Minor units -> major units, for storing back into a `numeric(17,4)` column. */
export function fromMinor(minor: number, currency?: string | null): number {
  if (!Number.isInteger(minor)) {
    throw new Error(`Minor units must be a whole number, got ${minor}`);
  }

  return minor / minorPerMajor(currency);
}

/**
 * Minor units of one currency as minor units of another at `rate` (the price
 * of one major unit of `from` in `to`), rounded once: 12.345 KWD at 3.25 is
 * 40.12 USD, so 12345 fils become 4012 cents. The rate is applied to the
 * major amounts, each side counted in its own currency's minor unit. Two
 * currencies of one scale are `round(minor * rate)` exactly, as before.
 */
export function convertMinor(minor: number, from: string, to: string, rate: number): number {
  const shift = amountScaleOf(to) - amountScaleOf(from);
  const converted = minor * rate;
  if (shift === 0) {
    return roundHalfAwayFromZero(converted);
  }
  return roundHalfAwayFromZero(shift > 0 ? converted * 10 ** shift : converted / 10 ** -shift);
}

/**
 * Rounds to the currency's amount scale: hundredths, or thousandths for a
 * three-decimal currency (`amountScaleOf`). For every currency of two
 * decimals or fewer this is the `Math.round(x * 100) / 100` the code always
 * used, bit for bit.
 */
export function roundToScale(value: number, currency?: string | null): number {
  const scale = 10 ** amountScaleOf(currency);
  return Math.round(value * scale) / scale;
}

/**
 * Rounds to a currency's own minor units, half away from zero: cents for EUR,
 * fils for KWD (12.3456 → 12.346), whole yen for JPY (#1139).
 */
export function roundToCurrency(value: number, currency: string | null | undefined): number {
  return roundToDecimals(value, minorUnitsOf(currency));
}

/** `roundToCurrency` for a caller that already knows the number of decimals. */
export function roundToDecimals(value: number, decimals: number): number {
  const scale = 10 ** decimals;
  // toPrecision drops the float tail first: 1.005 * 100 is 100.49999999999999.
  return roundHalfAwayFromZero(Number((value * scale).toPrecision(15))) / scale;
}

/** `roundToScale` of a figure that may be unknown: no figure stays null, never 0. */
export const roundOrNull = (
  value: number | null | undefined,
  currency?: string | null,
): number | null => (value === null || value === undefined ? null : roundToScale(value, currency));

/**
 * The decimals an amount is compared and fingerprinted with: three for a
 * three-decimal currency, else two, as every stored fingerprint was made.
 */
export const comparedDecimals = (currency: string | null | undefined): number =>
  minorUnitsOf(currency) === 3 ? 3 : 2;

/** Two amounts of one currency added in whole minor units, so no float tail is left. */
export const addMoney = (
  left: number | string,
  right: number | string,
  currency?: string | null,
): number => fromMinor(toMinor(left, currency) + toMinor(right, currency), currency);

/**
 * An amount as text in the digits its currency prints: "12.35" for EUR, "12.346" for KWD, "1235"
 * for JPY, rounded half away from zero (`toFixed(2)` printed 1.125 KWD as "1.13" and 1235 yen
 * with two decimals).
 */
export const formatDecimal = (value: number, currency: string | null | undefined): string =>
  roundToCurrency(value, currency).toFixed(minorUnitsOf(currency));

/**
 * An amount as text at the scale it is stored with (`amountScaleOf`: two decimals, three for KWD),
 * for a file the app reads back, such as the one-row statement a manual expense becomes.
 */
export const storedDecimal = (value: number, currency: string | null | undefined): string =>
  roundToScale(value, currency).toFixed(amountScaleOf(currency));

/**
 * How one converted row is rounded before rows are added. One name for it, so the rule changes in
 * one place: half away from zero in the currency's own units (`roundToCurrency`), so 1.005 is
 * 1.01 and a refund mirrors its charge (`Math.round` gave 1.00 and, for -1.125, -1.12).
 */
export const roundConvertedRow = (value: number, currency: string | null | undefined): number =>
  roundToCurrency(value, currency);

/** `count` rows that each convert to `one` (before rounding): each rounded, then added, once. */
export const convertedBucket = (
  one: number,
  count: number,
  currency: string | null | undefined,
): number => roundToScale(roundConvertedRow(one, currency) * count, currency);
