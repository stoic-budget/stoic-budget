import {
  blank,
  cardTailOf,
  dayOfMessage,
  hasStandaloneCode,
  notMoneySpans,
  type Span,
} from './bank-sms-text.helper';
import { CURRENCY_ALIASES } from './currency-aliases.helper';
import {
  CREDIT_WORDS,
  DEBIT_WORDS,
  firstIndexOf,
  NOT_PAYMENT_WORDS,
  OTP_WORDS,
  PROMO_WORDS,
  SHARE_WARNING,
} from './money-direction-words.helper';
import { CURRENCY_CODES } from './statement-currency-codes.helper';

/**
 * Reads the text message a bank sends after a payment ("Rs.450.00 debited
 * from A/c XX0001 on 30-11-26 to VPA acme.store@okbank") into one
 * transaction. No bank's own wording is assumed: the amount is the figure
 * beside a currency that no balance, limit or fee word comes right before;
 * the direction is the first debit or credit word; the payee follows "at",
 * "to", "from" and their kin, or the amount itself.
 */
export interface ParsedSms {
  /** Always positive; `direction` says which way it went. */
  amount: number;
  /** ISO code, or null when the message prints none. */
  currency: string | null;
  /** Null when the message says neither: the caller decides. */
  direction: 'debit' | 'credit' | null;
  /** YYYY-MM-DD. */
  date: string;
  merchant: string | null;
  cardTail: string | null;
}

/** A message that is not a payment. A one-time code is never kept, not even its text. */
export interface SkippedSms {
  ignored: 'otp' | 'promo' | 'no_amount';
}

export type SmsReading = ParsedSms | SkippedSms;

export const isSkippedSms = (reading: SmsReading): reading is SkippedSms => 'ignored' in reading;

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CURRENCY = [...Object.keys(CURRENCY_ALIASES), ...CURRENCY_CODES]
  .sort((a, b) => b.length - a.length)
  .map(token =>
    /^\p{L}/u.test(token) ? `(?<![\\p{L}])${escapeRegExp(token)}(?![\\p{L}])` : escapeRegExp(token),
  )
  .concat('(?<![\\p{L}])R(?=\\d)')
  .join('|');
const NUMBER = "(?:\\d{1,2}(?:,\\d{2})+,\\d{3}|\\d{1,3}(?:[ ,.'’]\\d{3})+|\\d+)(?:[.,]\\d{1,2})?";
const MONEY = new RegExp(
  `(?<c1>${CURRENCY})\\s?(?<n1>${NUMBER})(?!\\d)|(?<![\\d.,])(?<n2>${NUMBER})(?!\\d)\\s?(?<c2>${CURRENCY})`,
  'giu',
);
/** With no currency anywhere, a figure with two decimals is the next best thing. */
const BARE_MONEY = /(?<![\d.,])(?:\d{1,3}(?:[ ,.'’]\d{3})+|\d+)[.,]\d{2}(?![\d.,]?\d)/gu;

interface Money extends Span {
  amount: number;
  currency: string | null;
}

/** "1,02,801.86", "1 250,00", "1.250", "45.90": the last separator before one or two digits is the decimal one. */
function amountOf(figure: string): number {
  const decimals = figure.match(/[.,](\d{1,2})$/);
  const whole = (decimals ? figure.slice(0, decimals.index) : figure).replace(/[^\d]/g, '');
  return Number(`${whole}.${decimals?.[1] ?? '0'}`);
}

function currencyOf(token: string): string {
  const upper = token.toUpperCase();
  return CURRENCY_CODES.has(upper) ? upper : (CURRENCY_ALIASES[token.toLowerCase()] ?? 'ZAR');
}

function moneyIn(masked: string): Money[] {
  const tagged = Array.from(masked.matchAll(MONEY))
    // The rand's "R" glued to a figure is upper case; "r123" is a reference.
    .filter(match => (match.groups?.c1 ?? match.groups?.c2) !== 'r')
    .map(match => {
      const groups = match.groups ?? {};
      const start = match.index ?? 0;
      return {
        start,
        end: start + match[0].length,
        amount: amountOf(groups.n1 ?? groups.n2),
        currency: currencyOf(groups.c1 ?? groups.c2),
      };
    });
  if (tagged.length > 0) {
    return tagged;
  }
  return Array.from(masked.matchAll(BARE_MONEY), match => ({
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
    amount: amountOf(match[0]),
    currency: null,
  }));
}

/** Words close before a figure that make it a balance, a limit or a fee. */
const LOOK_BACK = 30;

function paymentOf(text: string, money: Money[]): Money | null {
  return (
    money.find((candidate, index) => {
      const from = Math.max(money[index - 1]?.end ?? 0, candidate.start - LOOK_BACK);
      return (
        candidate.amount > 0 &&
        firstIndexOf(NOT_PAYMENT_WORDS, text.slice(from, candidate.start)) < 0
      );
    }) ?? null
  );
}

function directionOf(text: string): ParsedSms['direction'] {
  const debit = firstIndexOf(DEBIT_WORDS, text);
  const credit = firstIndexOf(CREDIT_WORDS, text);
  if (debit < 0 && credit < 0) {
    return null;
  }
  return credit < 0 || (debit >= 0 && debit < credit) ? 'debit' : 'credit';
}

const PAYEE_MARK =
  /(?<![\p{L}])(?:at|to|from|by|towards|info:?|merchant:?|payee:?|в|у|от|אצל|בבית\s+העסק)\s+|(?<![\p{L}])ב-/giu;
const PAYEE_END =
  /\s+(?:on|via|using|ref|avl|available|bal|balance|thru|through|with|is|was|has|for|upi|txn|date|dt|at|not)(?![\p{L}])|\s+(?:בתאריך|ביום|יתרה|יתרת)|[;,!\n(]|\.(?:\s|$)|\s\+?\d{6,}|\s\d{1,2}[./-]\d{1,2}/iu;
const NOT_A_PAYEE = new RegExp(
  `^(?:a\\/c|acc|account|your|you|card|xx|the\\s+account|ваш|счет|счёт|карт|${CURRENCY})`,
  'iu',
);

function payeeAt(text: string, from: number): string | null {
  const rest = text.slice(from, from + 80);
  const end = rest.search(PAYEE_END);
  let payee = (end < 0 ? rest : rest.slice(0, end))
    .replace(/^[\s:.\-–—]+|[\s:.\-–—]+$/g, '')
    .replace(/^(?:vpa|upi[-/]?|pos)\s*/i, '');
  const handle = payee.match(/^([\w.-]+)@[\w.-]+$/);
  if (handle) {
    payee = handle[1].replace(/[._-]+/g, ' ');
  }
  const ok =
    payee.length >= 2 &&
    /\p{L}/u.test(payee) &&
    !/^\d/.test(payee) &&
    !NOT_A_PAYEE.test(payee) &&
    firstIndexOf(DEBIT_WORDS, payee) !== 0 &&
    firstIndexOf(CREDIT_WORDS, payee) !== 0 &&
    firstIndexOf(NOT_PAYMENT_WORDS, payee) !== 0;
  return ok ? payee : null;
}

function merchantOf(text: string, payment: Money): string | null {
  for (const mark of text.matchAll(PAYEE_MARK)) {
    const payee = payeeAt(text, (mark.index ?? 0) + mark[0].length);
    if (payee) {
      return payee;
    }
  }
  return payeeAt(text, payment.end);
}

/** A pasted run of messages, one per paragraph. */
export function splitSmsBatch(text: string): string[] {
  return text
    .split(/\r?\n\s*\r?\n/)
    .map(message => message.trim())
    .filter(Boolean);
}

/** Reads one message; `received` is when it arrived, the date when it prints none. */
export function parseBankSms(input: string, received: Date): SmsReading {
  const text = input.replace(/[  ]/g, ' ').replace(/−/g, '-').replace(/\r/g, '');
  const warnings = Array.from(text.matchAll(SHARE_WARNING), match => ({
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
  }));
  const masked = blank(text, [...warnings, ...notMoneySpans(text)]);
  const money = moneyIn(masked);
  if (
    firstIndexOf(OTP_WORDS, blank(text, warnings)) >= 0 &&
    hasStandaloneCode(blank(masked, money))
  ) {
    return { ignored: 'otp' };
  }
  const direction = directionOf(blank(text, warnings));
  if (direction === null && firstIndexOf(PROMO_WORDS, text) >= 0) {
    return { ignored: 'promo' };
  }
  const payment = paymentOf(text, money);
  if (!payment) {
    return { ignored: 'no_amount' };
  }
  return {
    amount: Math.round(payment.amount * 100) / 100,
    currency: payment.currency,
    direction,
    date: dayOfMessage(text, received),
    merchant: merchantOf(text, payment),
    cardTail: cardTailOf(text),
  };
}
