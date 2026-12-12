/**
 * A decimal as typed, in the notation `Number` reads: undefined when left empty, null when
 * it cannot be read. A comma is a decimal one before one or two digits, or after a lone
 * zero ("0,125"); anywhere else ("1,500") it could be either, so it is not guessed.
 */
export function typedDecimalText(raw: string): string | null | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  const parts = /^(\d+),(\d+)$/.exec(text);
  const plain =
    parts && (parts[1] === '0' || parts[2].length <= 2) ? `${parts[1]}.${parts[2]}` : text;
  return Number.isFinite(Number(plain)) ? plain : null;
}

/** A number as typed: undefined when left empty, null when it cannot be read. */
export function readTypedNumber(raw: string): number | null | undefined {
  const text = typedDecimalText(raw);
  return text === undefined || text === null ? text : Number(text);
}

/** A price as typed: like a number, never below zero. */
export function readTypedPrice(raw: string): number | null | undefined {
  const price = readTypedNumber(raw);
  return typeof price === 'number' && price < 0 ? null : price;
}
