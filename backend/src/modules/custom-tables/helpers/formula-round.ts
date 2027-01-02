/** How ROUND, ROUNDUP and ROUNDDOWN move a value: to the nearest, away from zero, toward it. */
export type RoundMode = 'round' | 'up' | 'down';

/** From this size a double has no fraction left to round. */
const WHOLE_FROM = 2 ** 52;

/**
 * As spreadsheets round: ROUND takes a half away from zero (-12.5 → -13), and every mode
 * works on the decimal the user sees, read to 15 significant digits, so 1.005 rounds to
 * 1.01 and 0.1 + 0.2 rounds up to 0.3, though in binary they are 1.00499… and 0.30000…04.
 * A negative `digits` rounds to tens, hundreds…; a value with nothing left to round stays.
 */
// not money: the ROUND, ROUNDUP and ROUNDDOWN of a user's formula
export function roundFormulaValue(value: number, digits: number, mode: RoundMode): number {
  const power = 10 ** Math.abs(digits);
  const scaled = digits < 0 ? Math.abs(value) / power : Math.abs(value) * power;
  // A whole value has nothing to round; a whole `scaled` does not prove it, since scaling can
  // hide a sum's binary noise (1.1 + 2.2 is 3.3000000000000003, yet exactly 330 times 100).
  const alreadyWhole = Number.isInteger(digits < 0 ? scaled : value);
  if (!Number.isFinite(scaled) || alreadyWhole || scaled >= WHOLE_FROM) {
    return value;
  }
  const magnitude = Number(scaled.toPrecision(15));
  const whole =
    mode === 'round'
      ? Math.round(magnitude)
      : mode === 'up'
        ? Math.ceil(magnitude)
        : Math.floor(magnitude);
  // `+ 0` turns the -0 of a small negative rounded away into 0.
  return Math.sign(value) * (digits < 0 ? whole * power : whole / power) + 0;
}
