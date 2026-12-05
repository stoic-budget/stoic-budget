/**
 * Decimal text and whole minor units, digit by digit: what a `numeric` column
 * hands back is read without passing through a float (`toMinor('1.005')` makes
 * 100 of it, this makes 101).
 */

const DECIMAL = /^(-)?(\d+)(?:\.(\d+))?$/;

/**
 * `text` (an optional minus, digits, an optional point and digits) in minor
 * units of `scale` decimals, rounded half away from zero on the first digit
 * dropped. Anything else throws, as does an amount past exact integers.
 */
export function minorFromDecimal(text: string, scale: number): number {
  const match = DECIMAL.exec(text);
  if (!match) {
    throw new Error(`Not a decimal number: ${JSON.stringify(text)}`);
  }
  const [, minus, whole, fraction = ''] = match;
  const kept = Number(`${whole}${fraction.slice(0, scale).padEnd(scale, '0')}`);
  const minor = kept + (Number(fraction.charAt(scale)) >= 5 ? 1 : 0);
  if (!Number.isSafeInteger(minor)) {
    throw new Error(`Amount ${text} is too large to represent exactly in minor units`);
  }
  // Nothing is not negative: "-0.00" is 0, never -0.
  return minus && minor !== 0 ? -minor : minor;
}

/** Minor units as decimal text with exactly `scale` decimals. */
export function decimalFromMinor(minor: number, scale: number): string {
  if (!Number.isSafeInteger(minor)) {
    throw new Error(`Minor units must be a whole number, got ${minor}`);
  }
  const digits = String(Math.abs(minor)).padStart(scale + 1, '0');
  const sign = minor < 0 ? '-' : '';
  if (scale === 0) {
    return `${sign}${digits}`;
  }
  return `${sign}${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}
