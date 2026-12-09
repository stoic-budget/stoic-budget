/** Nothing to chart yet: `all` on an empty workspace falls back to a year. */
export const EMPTY_WORKSPACE_DAYS = 365;

export function toNumber(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Ounces are small numbers: two decimals would round a silver stack to noise. */
// not money: ounces keep four decimals
export function round4(value: number): number {
  return Math.round(value * 10000) / 10000; // not money
}

/** The money core's rounding, under the name this module's callers use. */
export { roundToScale as round2 } from '../../common/utils/money.util';
