import { parseTypedAmount } from './contracts/money/typed';
import { minorUnitsOf } from './currency';

export interface TypedMoneyOptions {
  /** A lone group of three is thousands ("1,500"), for fields that have always read it so. */
  grouped?: boolean;
  /** A leading minus is allowed. */
  signed?: boolean;
  /** Nothing finer than the currency's minor unit. */
  minorOnly?: boolean;
}

const SPACE_GROUPED = /^\d{1,3}(\s\d{3})+([.,]\d*)?$/;
/** "1,500": thousands to some, one and a half to others, where three decimals are possible. */
export const COMMA_EITHER_WAY = /^\d*[1-9]\d*,\d{3}$/;
const LONE_GROUPS = /^[1-9]\d{0,2}([.,])\d{3}(\1\d{3})*$/;

/**
 * A typed money amount, for every form: the money core's reading
 * (`parseTypedAmount`) in the currency's decimals. Null for anything it cannot
 * read one way only, never 0.
 */
export function readTypedMoney(
  text: string,
  currency?: string | null,
  { grouped = false, signed = false, minorOnly = false }: TypedMoneyOptions = {},
): number | null {
  const decimals = minorUnitsOf(currency);
  let body = text.trim();
  const negative = signed && /^[-−–]/.test(body);
  if (negative) {
    body = body.slice(1).trim();
  }
  // "1,500" could be thousands or one and a half where the currency has three decimals: never guess.
  if (decimals >= 3 && COMMA_EITHER_WAY.test(body)) {
    return null;
  }
  if (grouped) {
    body = body.replace(/(\d)['’](?=\d{3}(?!\d))/g, '$1');
  }
  // A stray space is not a thousands mark.
  if (/\s/.test(body) && !SPACE_GROUPED.test(body)) {
    return null;
  }
  // Where a lone mark may group thousands, "10,0000" is a slip, not ten.
  if (grouped && decimals < 3 && /^\d*[.,]\d{4,}$/.test(body)) {
    return null;
  }
  const lone = grouped ? LONE_GROUPS.exec(body) : null;
  if (lone && (decimals < 3 || body.split(lone[1]).length > 2)) {
    body = body.split(lone[1]).join('');
  }
  // Counted in digits as typed: "1,000.000" is finer than cents even though its value is not.
  if (minorOnly && (/[.,](\d*)$/.exec(body)?.[1].length ?? 0) > decimals) {
    return null;
  }
  const value = parseTypedAmount(body, decimals);
  if (value === null) {
    return null;
  }
  return negative ? -value : value;
}

/**
 * A stored figure as field text. Three decimals in a currency that holds fewer would read
 * as a thousands group, so they are padded.
 */
export function moneyText(value: number | string, currency?: string | null): string {
  const text = String(value);
  return minorUnitsOf(currency) < 3 && /\.\d{3}$/.test(text) ? `${text}0` : text;
}

/** A balance field: emptied is the dash for zero; text that reads two ways is refused, never guessed. */
export function readBalanceField(text: string, currency?: string | null): number | null {
  return text.trim() === '' ? 0 : readTypedMoney(text, currency, { grouped: true, signed: true });
}
