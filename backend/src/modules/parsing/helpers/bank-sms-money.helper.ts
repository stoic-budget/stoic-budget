import type { Span } from './bank-sms-text.helper';
import { CURRENCY_ALIASES } from './currency-aliases.helper';
import { firstIndexOf, NOT_PAYMENT_WORDS } from './money-direction-words.helper';
import { CURRENCY_CODES } from './statement-currency-codes.helper';

/**
 * The figures of a bank's text message that are money: beside a currency, or,
 * when the message prints none, with two decimals.
 */
export interface Money extends Span {
  amount: number;
  currency: string | null;
  /** Roubles read from a lone "р": a weaker reading than a code or a sign. */
  roubleLetter?: true;
}

/** An alias that is also an English word ("please try 2 times"); its code in capitals still counts. */
const WORDS_IN_TEXT = new Set(['try']);
/** Currencies with three decimals: "KWD 12.500" is twelve and a half. */
const THREE_DECIMALS = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);
/** decimal(15,2) holds 13 integer digits. */
const MAX_INTEGER_DIGITS = 13;

/** "rs", "Rs" and "RS"; an ISO code only in capitals, so "pen" or "mad" in a sentence is a word. */
function spellings(alias: string): string[] {
  if (!/\p{L}/u.test(alias)) {
    return [alias];
  }
  const capital = alias.charAt(0).toUpperCase() + alias.slice(1);
  return [...new Set([alias, alias.toUpperCase(), capital])];
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CURRENCY = [
  ...Object.keys(CURRENCY_ALIASES)
    .filter(alias => !WORDS_IN_TEXT.has(alias))
    .flatMap(spellings),
  ...CURRENCY_CODES,
]
  .sort((a, b) => b.length - a.length)
  .map(token =>
    /^\p{L}/u.test(token) ? `(?<![\\p{L}])${escapeRegExp(token)}(?![\\p{L}])` : escapeRegExp(token),
  )
  // The rand's "R" glued to a figure: "R250.50".
  .concat('(?<![\\p{L}])R(?=\\d)')
  // Roubles the way many Russian banks print them, "350р"; not "р-н" (district) or "р/с" (account).
  .concat('(?<![\\p{L}])[рР](?![\\p{L}/-])')
  .join('|');
/**
 * Lakh groups, thousands groups or none, then up to two decimals. A figure with
 * no groups may also carry three after a dot (`fils` says when): "KWD 1234.567".
 */
const number = (fils: string) =>
  `(?:(?:\\d{1,2}(?:,\\d{2})+,\\d{3}|\\d{1,3}(?:[ ,.'’]\\d{3})+)(?:[.,]\\d{1,2})?|\\d+(?:\\.\\d{3}${fils}|[.,]\\d{1,2})?)`;
/** Before the figure, only a dinar-kind code takes its fils: "1234.567 USD 12.50" still finds the dollars. */
const FILS_BEFORE_CODE = `(?=\\s?(?:${[...THREE_DECIMALS].join('|')})(?![\\p{L}]))`;
const MONEY = new RegExp(
  `(?<c1>${CURRENCY})\\s?(?<n1>${number('')})(?!\\d)|(?<![\\d.,])(?<n2>${number(FILS_BEFORE_CODE)})(?!\\d)\\s?(?<c2>${CURRENCY})`,
  'gu',
);
/** "1234.567": no thousands group explains the last three digits, so they are decimals. */
const UNGROUPED_THREE_DECIMALS = /^\d{4,}\.\d{3}$/;
/** With no currency anywhere, a figure with two decimals is the next best thing. */
const BARE_MONEY = /(?<![\d.,])(?:\d{1,3}(?:[ ,.'’]\d{3})+|\d+)[.,]\d{2}(?![\d.,]?\d)/gu;

const isRoubleLetter = (token: string) => token === 'р' || token === 'Р';
/** "2026 р." is a year in Ukrainian: these letters are in Ukrainian words and not in Russian ones. */
const UKRAINIAN_LETTERS = /[іїєґІЇЄҐ]/u;

function currencyOf(token: string): string {
  if (token === 'R') {
    return 'ZAR';
  }
  if (isRoubleLetter(token)) {
    return 'RUB';
  }
  return CURRENCY_CODES.has(token) ? token : CURRENCY_ALIASES[token.toLowerCase()];
}

/**
 * "1,02,801.86", "1 250,00", "1.250", "45.90": the last separator before one
 * or two digits (three for the dinar's kind) is the decimal one. Null past
 * what a money column holds.
 */
function amountOf(figure: string, currency: string | null): number | null {
  const places =
    currency && THREE_DECIMALS.has(currency) ? /\.(\d{3})$|[.,](\d{1,2})$/ : /[.,](\d{1,2})$/;
  const decimals = figure.match(places);
  const whole = (decimals ? figure.slice(0, decimals.index) : figure).replace(/[^\d]/g, '');
  if (whole.replace(/^0+/, '').length > MAX_INTEGER_DIGITS) {
    return null;
  }
  return Number(`${whole || '0'}.${decimals?.[1] ?? decimals?.[2] ?? '0'}`);
}

function tagged(match: RegExpMatchArray): Money | null {
  const groups = match.groups ?? {};
  const token = groups.c1 ?? groups.c2;
  let figure = groups.n1 ?? groups.n2;
  const start = match.index ?? 0;
  let end = start + match[0].length;
  // "Ref R48291" is a reference; the rand always prints its cents.
  if (token === 'R' && !/[.,]\d{2}$/.test(figure)) {
    return null;
  }
  // "Rs 500 100 points": after the currency, a space groups thousands only in a figure with decimals.
  if (groups.c1 && figure.includes(' ') && !/[.,]\d{1,3}$/.test(figure)) {
    figure = figure.slice(0, figure.indexOf(' '));
    end = start + match[0].indexOf(figure) + figure.length;
  }
  const currency = currencyOf(token);
  // "USD 1234.567": three decimals no thousands group explains, in a currency that
  // has two. Known wrong, kept for now so no two-decimal currency changes here: the
  // old reading, 1234, never a thousand times more. #2144 decides what to show.
  if (!THREE_DECIMALS.has(currency) && UNGROUPED_THREE_DECIMALS.test(figure)) {
    figure = figure.slice(0, figure.indexOf('.'));
    end = start + match[0].indexOf(figure) + figure.length;
  }
  const amount = amountOf(figure, currency);
  if (amount === null) {
    return null;
  }
  return isRoubleLetter(token)
    ? { start, end, amount, currency, roubleLetter: true }
    : { start, end, amount, currency };
}

export function moneyIn(masked: string): Money[] {
  const found = Array.from(masked.matchAll(MONEY), tagged).filter(
    (money): money is Money => money !== null,
  );
  // A lone "р" is roubles only in Russian text that names no other currency: "до 2027 р. ... 150,00 UAH" is a year.
  const dropLetter =
    UKRAINIAN_LETTERS.test(masked) || found.some(money => money.currency !== 'RUB');
  const withCurrency = dropLetter ? found.filter(money => !money.roubleLetter) : found;
  if (withCurrency.length > 0) {
    return withCurrency;
  }
  return Array.from(masked.matchAll(BARE_MONEY), (match): Money | null => {
    const amount = amountOf(match[0], null);
    const start = match.index ?? 0;
    return amount === null ? null : { start, end: start + match[0].length, amount, currency: null };
  }).filter((money): money is Money => money !== null);
}

/**
 * A full stop that ends a sentence: the next one starts with a capital, not a
 * figure ("Бал. 900.00") or a small letter ("Avl. Bal. is INR 5,000.00").
 */
const SENTENCE_END = /[.!?]\s+(?=\p{Lu})/u;

/** Words close before a figure that make it a balance, a limit or a fee. */
const LOOK_BACK = 30;

/**
 * The first figure that is money and not a balance, a limit or a fee.
 * `masked` is the message with its dates, times and references blanked: they
 * do not push a "balance" out of reach ("balance as of 2025-10-09 05:50:37 is GHS970.19").
 */
export function paymentOf(masked: string, money: Money[]): Money | null {
  return (
    money.find((candidate, index) => {
      const from = Math.max(money[index - 1]?.end ?? 0, candidate.start - LOOK_BACK * 4);
      // Only this sentence: "Кредитний ліміт до 2027 р. Списано 150,00 UAH" pays 150.
      const sentence = masked.slice(from, candidate.start).split(SENTENCE_END).pop() ?? '';
      const before = sentence.replace(/\s+/g, ' ').slice(-LOOK_BACK);
      return candidate.amount > 0 && firstIndexOf(NOT_PAYMENT_WORDS, before) < 0;
    }) ?? null
  );
}
