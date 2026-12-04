/**
 * A price as typed: undefined when left empty, null when it cannot be read. A comma
 * is a decimal one only before one or two digits: "1,500" could be either.
 */
export function readTypedPrice(raw: string): number | null | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  const price = Number(text.replace(/^(\d+),(\d{1,2})$/, '$1.$2'));
  return Number.isFinite(price) && price >= 0 ? price : null;
}
