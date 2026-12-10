/** Nothing to chart yet: `all` on an empty workspace falls back to a year. */
export const EMPTY_WORKSPACE_DAYS = 365;

export function toNumber(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Ounces are small numbers: two decimals would round a silver stack to noise. */
// not money: ounces keep four decimals
export function round4(value: number): number {
  return Math.round(value * 10000) / 10000; // not money: ounces keep four decimals
}

/** The money core's rounding, under the name this module's callers use. */
export { roundToScale as round2 } from '../../common/utils/money.util';

/** The sum, or null when any part of it is unknown: a smaller number would read as the whole. */
export function sumKnown(values: ReadonlyArray<number | null>): number | null {
  let total = 0;
  for (const value of values) {
    if (value === null) return null;
    total += value;
  }
  return total;
}
