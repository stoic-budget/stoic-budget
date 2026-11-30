import {
  detectNumericDateOrder,
  findFullDates,
  parseDateParts,
  resolveDate,
} from './statement-date.helper';

/**
 * The parts of a bank's text message that are figures but never the amount:
 * a card's or account's last digits, dates, times, phone and reference
 * numbers, links. Each is blanked with spaces of its own length, so an index
 * in the blanked text is an index in the message.
 */

/** "XX1234", "*1234", "••1234", "x 0001". */
const CARD_MASK = /(?<![\p{L}\d])(?:[x*•]{2,}|[x*•]\s?)(\d{3,6})(?![\d.,]?\d)/giu;

/**
 * "ending 1234", "a/c no. 1234", "card 1234", "карта 1234", "המסתיים ב-1234";
 * Hebrew glues a preposition on ("בכרטיס 1234").
 */
const CARD_WORD =
  /(?:(?<![\p{L}])(?:ending(?:\s+(?:with|in))?|last\s+4\s+digits|a\/c(?:\s+no\.?)?|acct|account|card(?:\s+no\.?)?|карт[аеыуо]й?|сч[её]т[ау]?)|המסתיים\s+ב|כרטיס)\s*[:#.-]?\s*(?:[x*•]+)?(\d{4})(?![\d.,]?\d)/giu;

const LINK = /https?:\/\/\S+|www\.\S+/giu;
const TIME = /(?<!\d)\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\.?)?/giu;
/** A phone or a reference number: nine digits or more in one run, or "+" and digits. */
const LONG_NUMBER = /\+\d[\d ()-]{7,}\d|(?<![\d.,])\d{9,}(?![\d.,]?\d)/gu;
/** "30-Nov-26", which statements print with a four-digit year only. */
const SHORT_YEAR_DATE = /(?<![\p{L}\d])\d{1,2}-[a-z]{3}-\d{2}(?!\d)/giu;
/** "30/11": a day and a month, the year left out. */
const DAY_MONTH = /(?<![\d./-])\d{1,2}\/\d{1,2}(?![\d/])/gu;

export interface Span {
  start: number;
  end: number;
}

export function blank(text: string, spans: Span[]): string {
  let result = text;
  for (const { start, end } of spans) {
    result = result.slice(0, start) + ' '.repeat(end - start) + result.slice(end);
  }
  return result;
}

function spansOf(pattern: RegExp, text: string): Span[] {
  return Array.from(text.matchAll(pattern), match => ({
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
  }));
}

/** The last digits of the card or account the message names, if it names one. */
export function cardTailOf(text: string): string | null {
  const found = [...text.matchAll(CARD_MASK), ...text.matchAll(CARD_WORD)].sort(
    (a, b) => (a.index ?? 0) - (b.index ?? 0),
  )[0];
  return found?.[1] ?? null;
}

function isoDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The day the message names, or the day it arrived (in the server's time
 * zone: a caller that knows the person's passes that day). A date more than a
 * day after it, the slack for time zones, is a misread (a reference shaped
 * like a date) and gives way to it.
 */
export function dayOfMessage(text: string, received: Date): string {
  const order = detectNumericDateOrder([text]) ?? 'dmy';
  const full = findFullDates(text, order)[0]?.date;
  const short = [...text.matchAll(SHORT_YEAR_DATE), ...text.matchAll(DAY_MONTH)]
    .map(match => parseDateParts(match[0], order))
    .find(parts => parts !== null);
  const date = full ?? (short ? resolveDate(short, received) : null);
  const latest = new Date(received.getFullYear(), received.getMonth(), received.getDate() + 1);
  return isoDay(date && date.getTime() <= latest.getTime() ? date : received);
}

/** Every span of `text` that holds a figure that is not money. */
export function notMoneySpans(text: string): Span[] {
  const order = detectNumericDateOrder([text]) ?? 'dmy';
  return [
    ...spansOf(LINK, text),
    ...spansOf(CARD_MASK, text),
    ...spansOf(CARD_WORD, text),
    ...findFullDates(text, order).map(found => ({
      start: found.index,
      end: found.index + found.length,
    })),
    ...spansOf(SHORT_YEAR_DATE, text),
    ...spansOf(DAY_MONTH, text),
    ...spansOf(TIME, text),
    ...spansOf(LONG_NUMBER, text),
  ];
}

/** A code of four to eight digits standing alone ("482913", "482 913"): what a one-time password message carries. */
export function hasStandaloneCode(text: string): boolean {
  return /(?<![\p{L}\d.,])(?:\d{4,8}|\d{3}\s\d{3})(?![\d.,]?\d)/u.test(text);
}
