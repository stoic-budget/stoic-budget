import { roundToScale } from '../../common/utils/money.util';
import { CURRENCY_ALIASES } from '../parsing/helpers/currency-aliases.helper';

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

// "1 500" / "1\u00a0299,99": thousands grouped by a space, NBSP or narrow NBSP. A comma or dot
// groups only where no other reading is left: "1,200.50", "1.234,56", "12,345,678".
const AMOUNT_PATTERN =
  /(?<![\d.,])([1-9]\d{0,2}(?:,\d{3})+\.\d{1,2}|[1-9]\d{0,2}(?:\.\d{3})+,\d{1,2}|[1-9]\d{0,2}(?:([.,])\d{3})(?:\2\d{3})+|(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d{1,9})(?:[.,]\d{1,2})?)(?![\d.,])/gu;
const GROUP_SPACE_PATTERN = /[ \u00a0\u202f]/gu;
// Digits that are never a price: 192.168.100.200, 18:30, 24/7, 50 %, +7 701 123 45 67.
// A +phone holds at most 15 digits (E.164) and ends on a whole digit run.
const NOT_AMOUNT_PATTERN =
  /\d{1,3}(?:\.\d{1,3}){3}(?![\d.])|\d{1,2}:\d{2}|\d+\s*\/\s*\d+|\d+(?:[.,]\d+)?\s*%|\+\d(?:[ \u00a0\u202f()-]?\d){5,14}(?!\d)/gu;
const LAST_GROUP_PATTERN = /[ \u00a0\u202f]\d+$/u;
// A phone without its last group still has this many digits: that group is the price.
const MIN_PHONE_DIGITS = 10;
const DATE_LIKE_PATTERN = /^(?:0?[1-9]|[12]\d|3[01])\.(?:0[1-9]|1[0-2])$/u;
const LETTER_PATTERN = /\p{L}/u;
// decimal(15,2) holds 13 integer digits.
const MAX_INTEGER_DIGITS = 13;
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

// Own keys only: "constructor" in a chat line is a word, not a currency.
const aliasOf = (key: string): string | null =>
  Object.hasOwn(CURRENCY_ALIASES, key) ? CURRENCY_ALIASES[key] : null;

/** Any spelling the app knows ("₪", "zł", "ש"ח"), also with a closing full stop ("руб."). */
const takeCurrency = (token: string | undefined): string | null => {
  if (!token) return null;
  const normalised = token.toLowerCase();
  return aliasOf(normalised) ?? aliasOf(normalised.replace(/\.$/u, ''));
};

/**
 * "250р", "250 р.": the rouble's short form, kept out of the merchant. Its
 * currency stays the workspace's: Belarus writes its rouble "р." too, and a
 * Ukrainian "2026 р." is a year, so the letter alone never names one.
 */
const ROUBLE_LETTER = /^р\.?$/iu;

/** The figure as `Number` reads it: a mark that repeats or comes first groups, the last one before cents is decimal. */
function ungroupFigure(figure: string): string {
  const marks: string[] = figure.match(/[.,]/g) ?? [];
  const [group = '', last = group] = [marks[0], marks[marks.length - 1]];
  if (marks.length < 2) {
    return figure.replace(',', '.');
  }
  const ungrouped = figure.split(group).join('');
  return last === group ? ungrouped : ungrouped.replace(',', '.');
}

function readCandidate(text: string, match: RegExpMatchArray, takenUntil: number): AmountCandidate {
  const start = match.index ?? 0;
  const end = start + match[0].length;
  const digits = ungroupFigure(match[1].replace(GROUP_SPACE_PATTERN, ''));
  const amount = Number(digits);
  const integerDigits = digits.split('.')[0].length;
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
  const rouble = ROUBLE_LETTER.test(afterTokens[0] ?? '');
  const weak =
    DATE_LIKE_PATTERN.test(match[1]) ||
    LETTER_PATTERN.test(text[start - 1] ?? '') ||
    (!rouble && LETTER_PATTERN.test(text[end] ?? ''));
  const rest = rouble ? afterTokens.slice(1).join(' ') : after;
  return { ...base, weak, currency: null, currencyEnd: null, merchantParts: [before, rest] };
}

/**
 * "+7 701 123 45 67 1500": the phone pattern also swallows the price after
 * it. Its last group is the price when a currency follows it, or when it ends
 * the line and the rest is still a whole phone number.
 */
function phoneEnd(text: string, from: number, to: number): number {
  const phone = text.slice(from, to);
  const cut = phone.search(LAST_GROUP_PATTERN);
  if (cut < 0) return to;
  const rest = text.slice(to).trim();
  const restDigits = phone.slice(0, cut).replace(/\D/g, '').length;
  const priced = takeCurrency(rest.split(/\s+/)[0]) !== null;
  return priced || (!rest && restDigits >= MIN_PHONE_DIGITS) ? from + cut : to;
}

export function parseExpenseText(input: string): ParsedExpenseLine {
  const text = input.trim();
  if (!text || text.startsWith('/')) return null;

  // Blank out the digits that are never a price, so "67 500" after a phone
  // is not read as one grouped amount; positions stay those of `text`.
  let masked = text;
  for (const m of text.matchAll(NOT_AMOUNT_PATTERN)) {
    const from = m.index ?? 0;
    const to = m[0].startsWith('+') ? phoneEnd(text, from, from + m[0].length) : from + m[0].length;
    masked = masked.slice(0, from) + '_'.repeat(to - from) + masked.slice(to);
  }
  const candidates: AmountCandidate[] = [];
  let takenUntil = 0;
  for (const match of masked.matchAll(AMOUNT_PATTERN)) {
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

  return { amount: roundToScale(chosen.amount), currency: chosen.currency, merchant };
}
