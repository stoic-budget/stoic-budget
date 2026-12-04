/** An automatic quote older than this has stopped updating: the source quotes daily. */
const STALE_QUOTE_DAYS = 3;

/** The source failing leaves the old price in place, so only its age tells. */
export function isStaleQuote(
  holding: { priceSource: string; pricedAt: string | null },
  now = new Date(),
): boolean {
  if (holding.priceSource !== 'auto' || !holding.pricedAt) return false;
  return now.getTime() - new Date(holding.pricedAt).getTime() > STALE_QUOTE_DAYS * 86_400_000;
}

/**
 * A ticker the quote source has never priced: its 0 is no value, only the
 * lack of one, so it is shown and named as having no price (#696). A holding
 * that carries a price of its own (imported cash at 1) is counted, so it is not.
 */
export function isUnpriced(holding: {
  symbol: string | null;
  pricedAt: string | null;
  price: number;
}): boolean {
  return Boolean(holding.symbol) && holding.pricedAt === null && holding.price === 0;
}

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
