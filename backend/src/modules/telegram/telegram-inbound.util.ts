/**
 * Turns a chat line like "coffee 4.50", "4,50 € кофе" or "lunch 12.30 EUR"
 * into an expense. One number is the amount; a currency may sit next to it;
 * everything else is the merchant.
 *
 * A line is never booked on a guess: with several numbers the one carrying a
 * currency is the price; several bare numbers ("pizza 2 for 18.90") are
 * refused with a reply asking for the currency next to the price. Times,
 * 24/7, 50 % and +phone numbers are not candidates; a date-like "05.11" or a
 * number glued to a word ("7up") counts only when nothing better is there.
 */
export interface ParsedExpenseText {
  amount: number;
  currency: string | null;
  merchant: string;
}

/** A refusal names the bot reply to send; null is "no amount found". */
export type ParsedExpenseLine = ParsedExpenseText | 'expense_text_ambiguous' | null;

const CURRENCY_ALIASES: Record<string, string> = {
  '€': 'EUR',
  eur: 'EUR',
  евро: 'EUR',
  $: 'USD',
  usd: 'USD',
  '£': 'GBP',
  gbp: 'GBP',
  '₸': 'KZT',
  kzt: 'KZT',
  тг: 'KZT',
  тенге: 'KZT',
  '₽': 'RUB',
  rub: 'RUB',
  руб: 'RUB',
  '₴': 'UAH',
  uah: 'UAH',
  грн: 'UAH',
  pln: 'PLN',
  zł: 'PLN',
  chf: 'CHF',
  czk: 'CZK',
  sek: 'SEK',
  try: 'TRY',
  '₺': 'TRY',
};

// "1 500" / "1\u00a0299,99": thousands grouped by a space, NBSP or narrow NBSP.
const AMOUNT_PATTERN =
  /(?<![\d.,])((?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d{1,9})(?:[.,]\d{1,2})?)(?![\d.,])/gu;
const GROUP_SPACE_PATTERN = /[ \u00a0\u202f]/gu;
// Digits that are never a price: 18:30, 24/7, 50 %, +7 701 123 45 67.
const NOT_AMOUNT_PATTERN =
  /\d{1,2}:\d{2}|\d+\s*\/\s*\d+|\d+(?:[.,]\d+)?\s*%|\+\d[\d \u00a0\u202f()-]{5,}\d/gu;
const DATE_LIKE_PATTERN = /^(?:0?[1-9]|[12]\d|3[01])\.(?:0[1-9]|1[0-2])$/u;
const LETTER_PATTERN = /\p{L}/u;
// decimal(15,2) holds 13 integer digits.
const MAX_INTEGER_DIGITS = 13;
const CURRENCY_PATTERN = /^(€|\$|£|₸|₽|₴|₺|[a-zа-яё]{2,5})$/iu;
const SEPARATOR_PATTERN = /[\s\-–—:,;]/u;

// A loop rather than /[…]+$/: an anchored run of separators backtracks
// quadratically on long user text.
function trimSeparators(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && SEPARATOR_PATTERN.test(value[start])) {
    start++;
  }
  while (end > start && SEPARATOR_PATTERN.test(value[end - 1])) {
    end--;
  }
  return value.slice(start, end);
}

interface AmountCandidate {
  amount: number;
  integerDigits: number;
  currency: string | null;
  /** End of a currency token after the number: it is not the next number's. */
  currencyEnd: number | null;
  /** A date-like or word-glued number: the price only when nothing else is. */
  weak: boolean;
  merchantParts: string[];
}

const takeCurrency = (token: string | undefined): string | null => {
  if (!token) return null;
  const normalised = token.toLowerCase();
  return CURRENCY_PATTERN.test(token) && CURRENCY_ALIASES[normalised]
    ? CURRENCY_ALIASES[normalised]
    : null;
};

function readCandidate(text: string, match: RegExpMatchArray, takenUntil: number): AmountCandidate {
  const start = match.index ?? 0;
  const end = start + match[0].length;
  const digits = match[1].replace(GROUP_SPACE_PATTERN, '');
  const amount = Number(digits.replace(',', '.'));
  const integerDigits = digits.split(/[.,]/)[0].length;
  const before = text.slice(0, start).trim();
  const after = text.slice(end).trim();
  const base = { amount, integerDigits, weak: false };

  // A currency glued to the amount ("4.50€", "450тг") or the next/previous token.
  const afterTokens = after.split(/\s+/).filter(Boolean);
  const beforeTokens = before.split(/\s+/).filter(Boolean);
  const afterCurrency = takeCurrency(afterTokens[0]);
  if (afterCurrency) {
    return {
      ...base,
      currency: afterCurrency,
      currencyEnd: text.indexOf(afterTokens[0], end) + afterTokens[0].length,
      merchantParts: [before, afterTokens.slice(1).join(' ')],
    };
  }
  const lastBefore = beforeTokens[beforeTokens.length - 1];
  const lastBeforeStart = text.slice(0, start).trimEnd().length - (lastBefore?.length ?? 0);
  const beforeCurrency = lastBeforeStart >= takenUntil ? takeCurrency(lastBefore) : null;
  if (beforeCurrency) {
    return {
      ...base,
      currency: beforeCurrency,
      currencyEnd: null,
      merchantParts: [beforeTokens.slice(0, -1).join(' '), after],
    };
  }
  const weak =
    DATE_LIKE_PATTERN.test(match[1]) ||
    LETTER_PATTERN.test(text[start - 1] ?? '') ||
    LETTER_PATTERN.test(text[end] ?? '');
  return { ...base, weak, currency: null, currencyEnd: null, merchantParts: [before, after] };
}

export function parseExpenseText(input: string): ParsedExpenseLine {
  const text = input.trim();
  if (!text || text.startsWith('/')) return null;

  const blocked = [...text.matchAll(NOT_AMOUNT_PATTERN)].map(m => {
    const from = m.index ?? 0;
    return [from, from + m[0].length];
  });
  const candidates: AmountCandidate[] = [];
  let takenUntil = 0;
  for (const match of text.matchAll(AMOUNT_PATTERN)) {
    const from = match.index ?? 0;
    const to = from + match[0].length;
    if (blocked.some(([start, end]) => from < end && to > start)) continue;
    const candidate = readCandidate(text, match, takenUntil);
    takenUntil = candidate.currencyEnd ?? takenUntil;
    candidates.push(candidate);
  }

  const withCurrency = candidates.filter(c => c.currency);
  const strong = candidates.filter(c => !c.weak);
  const pool = withCurrency.length ? withCurrency : strong.length ? strong : candidates;
  if (pool.length > 1) return 'expense_text_ambiguous';
  const chosen = pool[0];
  if (!(chosen && chosen.amount > 0) || chosen.integerDigits > MAX_INTEGER_DIGITS) return null;

  const merchant = trimSeparators(chosen.merchantParts.join(' ')).replace(/\s+/g, ' ');

  return { amount: Math.round(chosen.amount * 100) / 100, currency: chosen.currency, merchant };
}
