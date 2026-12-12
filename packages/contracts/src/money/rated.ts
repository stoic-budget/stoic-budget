/**
 * "No rate, no total": the one place that decides whether a money figure is known.
 *
 * A figure that adds up amounts in more than one currency is known only when every
 * currency in it had a rate for its day. Otherwise it is `null` (shown as a dash), never
 * the smaller sum that left those rows out, and `missing` names what to fix: each
 * currency with the earliest day a manual rate must cover.
 */
export interface MissingRate {
  currency: string;
  /** `YYYY-MM-DD`: a manual rate dated this day (or before) covers the currency from here on. */
  firstDay: string;
  /** The currency the rate has to lead into; absent when that is the workspace currency. */
  to?: string;
}

export interface Rated {
  /** True when at least one currency had no rate. */
  readonly unrated: boolean;
  readonly missing: MissingRate[];
  /** `value`, or `null` when a rate is missing. */
  known<T>(value: T): T | null;
}

/**
 * `missing` from the converter of the figure (`missingFrom`); `alsoLeftOut` are currencies another
 * part of the same figure left out (the cash and debt lines of a balance), which have no day to name.
 */
export function rated(missing: MissingRate[], alsoLeftOut: readonly string[] = []): Rated {
  const unrated = missing.length > 0 || alsoLeftOut.length > 0;
  return { unrated, missing, known: value => (unrated ? null : value) };
}
