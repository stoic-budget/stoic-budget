/** "1,380" or "1.380": thousands to some readers, three decimals to others. */
const THOUSANDS_OR_DECIMALS = /^\d*[1-9]\d*[.,]\d{3}$/;

/**
 * A typed exchange rate, with a decimal point or comma: "1380", "1.38", "0,0007".
 * Null when it cannot be read one way only: "1,380" or "1.380" is thousands to
 * some and 1.38 to others, and a rate a thousand times off moves every converted
 * figure. "1.3800" or "0,375" read one way, so a rate with three decimals can be typed.
 */
export function readTypedRate(text: string): number | null {
  const typed = text.trim();
  if (THOUSANDS_OR_DECIMALS.test(typed)) {
    return null;
  }
  const normalized = typed.replace(',', '.'); // not money: an exchange rate, not an amount
  if (!/^\d*\.?\d+$/.test(normalized)) {
    return null;
  }
  const rate = Number(normalized);
  return rate > 0 ? rate : null;
}
