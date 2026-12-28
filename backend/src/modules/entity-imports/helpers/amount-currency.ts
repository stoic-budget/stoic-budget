import { normalizeNumber } from '../../../common/utils/number-normalizer.util';

/** Signs that name exactly one currency. Letter marks such as "kr" or "Fr" name several and none. */
const CURRENCY_SYMBOLS: Record<string, string> = {
  '€': 'EUR',
  '₽': 'RUB',
  '₸': 'KZT',
  '£': 'GBP',
  '₪': 'ILS',
  '₴': 'UAH',
  '₺': 'TRY',
  '₹': 'INR',
  '₩': 'KRW',
  '₫': 'VND',
  '₦': 'NGN',
  '₱': 'PHP',
  zł: 'PLN',
  '₾': 'GEL',
  '₼': 'AZN',
  '฿': 'THB',
};

/**
 * "$" and "¥" written alone are each several currencies, those whose own countries print the bare
 * sign. One reads as the import's currency when that is among them, else as the first, as it always has.
 */
const SHARED_SIGNS: Record<string, readonly string[]> = {
  $: 'USD CAD AUD NZD SGD HKD MXN TWD ARS CLP COP UYU CUP DOP BSD BBD BZD BMD KYD XCD JMD TTD GYD SRD LRD NAD FJD SBD BND'.split(
    ' ',
  ),
  '¥': ['JPY', 'CNY'],
};

/**
 * Letters written against "$" or "¥" that say which currency it is (besides any ISO code:
 * "USD$40"). "C$" and "B$" are each two currencies, so they narrow like a bare sign.
 */
const SIGN_PREFIXES: Record<string, Record<string, string | readonly string[]>> = {
  $: {
    US: 'USD',
    CA: 'CAD',
    CAN: 'CAD',
    CDN: 'CAD',
    C: ['CAD', 'NIO'],
    AU: 'AUD',
    A: 'AUD',
    NZ: 'NZD',
    HK: 'HKD',
    S: 'SGD',
    SG: 'SGD',
    R: 'BRL',
    MX: 'MXN',
    MEX: 'MXN',
    NT: 'TWD',
    RD: 'DOP',
    J: 'JMD',
    TT: 'TTD',
    EC: 'XCD',
    BZ: 'BZD',
    N: 'NAD',
    B: ['BND', 'BSD'],
    BDS: 'BBD',
    FJ: 'FJD',
  },
  '¥': { CN: 'CNY', RMB: 'CNY', JP: 'JPY' },
};

/** Common words for a currency that are not its ISO code. */
const CURRENCY_WORDS: Record<string, string> = { LEI: 'RON', RMB: 'CNY', NIS: 'ILS', RUR: 'RUB' };

/** Any three letters read as a code; only a real one may re-denominate a record. */
export const knownCurrency = (code: string | null): string | null =>
  code && Intl.supportedValuesOf('currency').includes(code) ? code : null;

/** The currency letters name as an ISO code or a common word, or null. */
const namedBy = (letters: string): string | null =>
  knownCurrency(letters.toUpperCase()) ?? CURRENCY_WORDS[letters.toUpperCase()] ?? null;

/** Why an amount cell cannot be booked, with what the sheet wrote: "AUS$", or "US$ / CAD". */
export type AmountProblem = { reason: 'unknown_currency' | 'two_currencies'; detail: string };

type Claim = { named: readonly string[]; written: string };

/** Letters on both sides of "$" that mean US dollars, as Uruguay and Argentina write them. */
const AROUND_SIGN: Record<string, string> = { U$S: 'USD', U$D: 'USD' };

/**
 * Codes that are also English words. In lower case they count beside "$" never ("$5 cup"), and in a
 * cell with no sign only as its one word ("40 all" as on main, but not "Paid 40 for all").
 */
const WORD_CODES = [
  'ALL',
  'BAM',
  'BOB',
  'COP',
  'CUP',
  'GEL',
  'MAD',
  'MOP',
  'PEN',
  'SOS',
  'TOP',
  'TRY',
];

/** Whether a code in capitals beside a shared sign counts: not an English word it cannot mean ("$40 ALL"). */
const capitalsCount = (sign: string, key: string): boolean =>
  SHARED_SIGNS[sign].includes(key) || !WORD_CODES.includes(key);

/** Whether letters in lower case beside a shared sign still name it: a code it stands for, or "us". */
const lowerCounts = (sign: string, key: string): boolean =>
  (SHARED_SIGNS[sign].includes(key) && !WORD_CODES.includes(key)) || (sign === '$' && key === 'US');

/** Letters against a sign on either side or both, glued or spaced, dotted or not: "US$", "U.S. $", "$US", "U$S". */
const lettersAround = (sign: string): RegExp => {
  const mark = sign === '$' ? '\\$' : sign;
  const letters = '((?:[A-Za-z]\\.?)+)';
  return new RegExp(`(?<![A-Za-z.])(?:${letters}(\\s*))?${mark}(?:(\\s*)${letters}(?![A-Za-z]))?`);
};

type Side = { letters: string; glued: boolean; written: string; first: boolean };

/**
 * What one side's letters claim. Glued, they must name a currency, or the cell is refused. Set
 * apart, a code or prefix counts in capitals, or in lower case when the sign stands for it
 * ("$40 usd", "us $40"); a lone capital prefix ("C $40") is refused, since it is no bare sign;
 * anything else is a note ("Coffee $4", "Plan B $40", "a $40 fee").
 */
function sideClaim(sign: string, side: Side): { claim?: Claim; problem?: AmountProblem } {
  const plain = side.letters.replace(/\./g, '');
  const key = plain.toUpperCase();
  const unknown: AmountProblem = { reason: 'unknown_currency', detail: side.written };
  if (side.glued) {
    const named = SIGN_PREFIXES[sign][key] ?? namedBy(key);
    return named ? { claim: toClaim(named, side.written) } : { problem: unknown };
  }
  if (key.length === 1) {
    return plain === key && side.first && SIGN_PREFIXES[sign][key] ? { problem: unknown } : {};
  }
  const counts = plain === key ? capitalsCount(sign, key) : lowerCounts(sign, key);
  const named = counts ? (SIGN_PREFIXES[sign][key] ?? namedBy(key)) : null;
  return named ? { claim: toClaim(named, side.written) } : {};
}

const toClaim = (named: string | readonly string[], written: string): Claim => ({
  named: typeof named === 'string' ? [named] : named,
  written,
});

/** What the letters against a shared sign claim, and the cell without them and the sign. */
function signClaim(
  sign: string,
  cell: string,
): { claim?: Claim; problem?: AmountProblem; rest: string } {
  const around = lettersAround(sign).exec(cell);
  const rest = (around ? cell.replace(around[0], '') : cell).split(sign).join('');
  if (!around) {
    return { rest };
  }
  const [whole, before, beforeGap, afterGap, after] = around;
  // A lone prefix counts only when no other words come before it: "Plan B $40" is a note.
  const first = !/[A-Za-z]/.test(cell.slice(0, around.index));
  const left: Side | null = before
    ? { letters: before, glued: beforeGap === '', written: `${before}${beforeGap}${sign}`, first }
    : null;
  const right: Side | null = after
    ? {
        letters: after,
        glued: afterGap === '',
        written: `${sign}${afterGap}${after}`,
        first: false,
      }
    : null;
  if (left && right) {
    const both = `${left.letters}${sign}${right.letters}`.replace(/\./g, '').toUpperCase();
    if (AROUND_SIGN[both]) {
      return { claim: toClaim(AROUND_SIGN[both], whole.trim()), rest };
    }
    if (left.glued && right.glued) {
      return { problem: { reason: 'unknown_currency', detail: whole.trim() }, rest };
    }
  }
  const side = left?.glued || !right?.glued ? (left ?? right) : right;
  return side ? { ...sideClaim(sign, side), rest } : { rest };
}

/** Claims that share no currency are two; a claim narrowing another ("C$40 CAD") is one. */
function settle(claims: Claim[]): { common: readonly string[]; problem?: AmountProblem } {
  const common = claims.reduce<readonly string[]>(
    (left, claim) => left.filter(code => claim.named.includes(code)),
    claims[0].named,
  );
  if (common.length) {
    return { common };
  }
  const first = claims[0];
  const other =
    claims.find(claim => !claim.named.some(code => first.named.includes(code))) ??
    claims[claims.length - 1];
  return {
    common,
    problem: { reason: 'two_currencies', detail: `${first.written} / ${other.written}` },
  };
}

/**
 * Codes, common words and, beside a shared sign, its prefixes elsewhere in the cell ("$40 CDN").
 * Capitals count, except an English word beside a shared sign that cannot mean it. In lower case
 * a word counts beside a shared sign when the sign stands for it ("$40 usd"); in a cell with no
 * sign when set apart by spaces, as on main ("40 usd net"), an English word only as its one word. "$40 all", "29 all-in", "40/cup" and "40 USD all"
 * keep their notes as notes.
 */
function wordClaims(
  cleaned: string,
  sign: string | undefined,
  plain: boolean,
  alone: string | null,
): Claim[] {
  // Words set apart by spaces or the cell's edge: "usd" in "40 usd net", not in "40/usd".
  const apart = new Set(cleaned.split(/\s+/));
  const counts = (word: string, key: string): boolean => {
    if (word === key) {
      return !sign || capitalsCount(sign, key);
    }
    if (sign) {
      return lowerCounts(sign, key);
    }
    return word === alone || (plain && apart.has(word) && !WORD_CODES.includes(key));
  };
  const claims: Claim[] = [];
  for (const [, word] of cleaned.matchAll(/(?<![A-Za-z])([A-Za-z]{2,3})(?![A-Za-z])/g)) {
    const key = word.toUpperCase();
    const named = counts(word, key)
      ? (sign && SIGN_PREFIXES[sign][key]) || (word.length === 3 ? namedBy(word) : null)
      : null;
    if (named) {
      claims.push(toClaim(named, word));
    }
  }
  return claims;
}

/** The one word of a cell, set apart by spaces, or null: "40 din", "din 40", but not "40net". */
function onlyWord(text: string): string | null {
  const words = text.split(/\s+/).filter(token => /\p{L}/u.test(token));
  return words.length === 1 && /^[A-Za-z]+$/.test(words[0]) ? words[0] : null;
}

/**
 * The figure of an amount cell and the currency it names: a sign naming one currency, a shared sign
 * narrowed by letters against it, an ISO code or a common word. A shared sign alone leaves `shared`
 * open. Notes ("$40 all", "29 all-in") name nothing; a cell with no currency at all gives back its
 * lone unknown word, which the row refuses unless its currency column says one.
 */
export function readAmount(raw: string): {
  value: number | null;
  currency: string | null;
  shared: readonly string[] | null;
  problem: AmountProblem | null;
  lone: string | null;
} {
  const text = String(raw ?? '')
    .trim()
    .replace(/＄/g, '$')
    .replace(/￥/g, '¥');
  const claims: Claim[] = [];
  let problem: AmountProblem | null = null;
  let cleaned = text;
  // In the order the cell writes them, so a refusal names them as written.
  const symbols = Object.keys(CURRENCY_SYMBOLS).filter(symbol => text.includes(symbol));
  for (const symbol of symbols.sort((a, b) => text.indexOf(a) - text.indexOf(b))) {
    claims.push({ named: [CURRENCY_SYMBOLS[symbol]], written: symbol });
    // "zł." is the sign with its dot: left behind, the dot would read as a thousands separator.
    cleaned = cleaned.split(symbol === 'zł' ? /zł\.?/ : symbol).join('');
  }
  const sign = Object.keys(SHARED_SIGNS).find(mark => cleaned.includes(mark));
  if (sign) {
    const read = signClaim(sign, cleaned);
    cleaned = read.rest;
    problem = read.problem ?? null;
    claims.push(...(read.claim ? [read.claim] : []));
  }
  const plain = !(sign || claims.length);
  const alone = plain ? onlyWord(text) : null;
  claims.push(...wordClaims(cleaned, sign, plain, alone));
  const settled = claims.length ? settle(claims) : null;
  problem ??= settled?.problem ?? null;
  const common = settled ? settled.common : sign ? SHARED_SIGNS[sign] : null;
  // Three-letter words leave before the figure is read: left in, they hide a minus or brackets.
  const figureText = cleaned.replace(/(?<!\S)[A-Za-z]{3}(?!\S)/g, ' ').replace(/%/g, '');
  const value = normalizeNumber(figureText.trim(), { loneDotIsDecimal: true });
  // A word only matters beside a figure: an empty or unreadable cell is reported for itself.
  const figure = value !== null;
  return {
    value,
    currency: !problem && common?.length === 1 ? common[0] : null,
    shared: !problem && common && common.length > 1 ? common : null,
    problem: figure ? problem : null,
    lone: figure && !claims.length && /^[A-Za-z]{3}$/.test(alone ?? '') ? alone : null,
  };
}
