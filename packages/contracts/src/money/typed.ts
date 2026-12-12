/**
 * What a person typed into an amount field, as a number — one reading for every
 * form, so "1,5" is 1.5 on every screen.
 *
 * Spaces and thin spaces group digits. With both `.` and `,` the last one is
 * the decimal mark and the other groups thousands ("1,234.56", "1.234,56").
 * A lone separator is a decimal mark, except when exactly three digits follow
 * it and the currency has fewer than three decimals ("5,000"): that could mean
 * five thousand or five, so it is refused rather than guessed. Null for
 * anything that is not a plain non-negative amount.
 */
export function parseTypedAmount(text: string, decimals = 2): number | null {
  const compact = text.replace(/[\s  ]/g, '');
  if (!/^[\d.,]+$/.test(compact) || !/\d/.test(compact)) {
    return null;
  }
  const lastDot = compact.lastIndexOf('.');
  const lastComma = compact.lastIndexOf(',');
  const mark = Math.max(lastDot, lastComma);
  let normalized = compact;
  if (lastDot >= 0 && lastComma >= 0) {
    const group = lastDot > lastComma ? ',' : '.';
    const whole = compact.slice(0, mark);
    const fraction = compact.slice(mark + 1);
    const grouped = new RegExp(`^\\d{1,3}(\\${group}\\d{3})+$`);
    if (!(grouped.test(whole) && /^\d*$/.test(fraction))) {
      return null;
    }
    normalized = `${whole.split(group).join('')}.${fraction}`;
  } else if (mark >= 0) {
    const parts = compact.split(compact[mark]);
    if (parts.length > 2 || (parts[1].length === 3 && decimals < 3)) {
      return null;
    }
    normalized = parts.join('.');
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}
