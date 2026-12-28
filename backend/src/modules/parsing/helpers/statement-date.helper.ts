/**
 * Dates the way statements print them: "02/06/2025", "09/13" (no year),
 * "1 mei", "20. 06. 2023", "02-Mar-2025", "02Jul24", "02 janv. 25", "Sep 3, 2025", "31 janvier 2025", "2025-05-31".
 *
 * Whether "09/01" is the 9th of January or September 1st is a property of the
 * document, not of one date, so callers settle the order once per statement
 * with `detectNumericDateOrder` and pass it in.
 */

export type NumericDateOrder = 'dmy' | 'mdy';

export interface DateParts {
  day: number;
  month: number;
  year?: number;
}

/** Month names and abbreviations in English, French, Dutch, German and Spanish. */
const MONTH_NAMES = [
  ['jan', 'january', 'janv', 'janvier', 'januari', 'januar', 'ene', 'enero'],
  ['feb', 'february', 'fev', 'fevr', 'fevrier', 'februari', 'februar', 'febrero'],
  ['mar', 'march', 'mars', 'mrt', 'maart', 'marz', 'marzo'],
  ['apr', 'april', 'avr', 'avril', 'abr', 'abril'],
  ['may', 'mai', 'mei', 'mayo'],
  ['jun', 'june', 'juin', 'juni', 'junio'],
  ['jul', 'july', 'juil', 'juillet', 'juli', 'julio'],
  ['aug', 'august', 'aout', 'augustus', 'ago', 'agosto'],
  ['sep', 'sept', 'september', 'septembre', 'set', 'septiembre', 'setiembre'],
  ['oct', 'october', 'octobre', 'okt', 'oktober', 'octubre'],
  ['nov', 'november', 'novembre', 'noviembre'],
  ['dec', 'december', 'decembre', 'dez', 'dezember', 'dic', 'diciembre'],
];
const MONTHS: Record<string, number> = Object.fromEntries(
  MONTH_NAMES.flatMap((names, index) => names.map(name => [name, index + 1])),
);

/**
 * Lower case without accents, one character in for one character out, so a
 * match index in the folded text is also an index in the original.
 */
export function foldText(text: string): string {
  return Array.from(text, char => {
    const folded = char.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    return folded.length === 1 ? folded : char;
  }).join('');
}

function monthFromName(name: string): number | null {
  return MONTHS[foldText(name).replace(/\.$/, '')] ?? null;
}

function fullYear(year: string | undefined): number | undefined {
  if (!year) {
    return undefined;
  }
  const value = Number(year);
  if (year.length === 4) {
    return value;
  }
  return value <= 69 ? 2000 + value : 1900 + value;
}

function valid(parts: DateParts): DateParts | null {
  const { day, month } = parts;
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? parts : null;
}

/**
 * Spanish in full: "5 de mayo de 2026", "1 de enero del 2026", "5 de mayo". The month in full, and
 * "de" before the year too, so a street such as "Av. 16 de Septiembre 2010" stays an address.
 */
const SPANISH_LONG_DATE =
  /^(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+del?\s+((?:19|20)\d{2}))?$/;

const YEAR_FIRST = /^((?:19|20)\d{2})([/.])(\d{1,2})\2(\d{1,2})$/;

/** Parses text that is exactly one date, or returns null. */
export function parseDateParts(text: string, order: NumericDateOrder): DateParts | null {
  const value = foldText(text.trim());

  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    return valid({ year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]) });
  }

  // Year first, as Hong Kong, China and Japan print it: "2020/09/30", "2020.09.30".
  const yearFirst = value.match(YEAR_FIRST);
  if (yearFirst) {
    const [, year, , month, day] = yearFirst;
    return valid({ year: Number(year), month: Number(month), day: Number(day) });
  }

  // Czech and Slovak statements space the parts and close with a dot: "20. 06. 2023", "3.3.".
  const numeric =
    value.match(/^(\d{1,2})[./-](\d{1,2})(?:[./-]((?:19|20)\d{2}|\d{2}))?$/) ??
    value.match(/^(\d{1,2})\. ?(\d{1,2})\.(?: ?((?:19|20)\d{2}))?$/);
  if (numeric) {
    const [first, second] = [Number(numeric[1]), Number(numeric[2])];
    const [day, month] = order === 'mdy' ? [second, first] : [first, second];
    return valid({ day, month, year: fullYear(numeric[3]) });
  }

  const dayFirst =
    value.match(
      // "18 May 23." closes with a full stop on some statements; "12th Apr" writes the day's ordinal,
      // German "3. März 2026" a full stop after the day.
      /^(\d{1,2})(?:er|st|nd|rd|th|\.)?[\s-]*([a-z]+)\.?,?(?:[\s-]*((?:19|20)\d{2}|\d{2}))?\.?$/,
    ) ?? value.match(SPANISH_LONG_DATE);
  if (dayFirst) {
    const month = monthFromName(dayFirst[2]);
    return month ? valid({ day: Number(dayFirst[1]), month, year: fullYear(dayFirst[3]) }) : null;
  }

  // "Sep 3", "Sep 3, 2025", "JAN01", "JUL 31/24" and "September 7,2017" as OCR
  // reads it. A year is 19xx or 20xx: "Jun 18 4239" is a date and a check number.
  const monthFirst = value.match(
    /^([a-z]+)\.?\s*(\d{1,2})(?:,?\s+((?:19|20)\d{2})|,((?:19|20)\d{2})|\/(\d{2}))?,?$/,
  );
  if (monthFirst) {
    const month = monthFromName(monthFirst[1]);
    const year = fullYear(monthFirst[3] ?? monthFirst[4] ?? monthFirst[5]);
    return month ? valid({ day: Number(monthFirst[2]), month, year }) : null;
  }

  return null;
}

/**
 * "dmy" or "mdy" for numeric dates, decided by a component that can only be a
 * day ("17/01" is day-first, "09/13" and "12-31" month-first). Null when nothing decides.
 */
export function detectNumericDateOrder(samples: string[]): NumericDateOrder | null {
  let dayFirst = false;
  let monthFirst = false;
  for (const sample of samples) {
    // Not the month and day of a year-first date ("2020/09/30", "2020-09-30").
    for (const match of sample.matchAll(
      /(?<![\d./-])(\d{1,2})[./-](\d{1,2})(?:[./-]\d{2,4})?\b/g,
    )) {
      dayFirst ||= Number(match[1]) > 12 && Number(match[2]) <= 12;
      monthFirst ||= Number(match[2]) > 12 && Number(match[1]) <= 12;
    }
  }
  if (dayFirst === monthFirst) {
    return null;
  }
  return dayFirst ? 'dmy' : 'mdy';
}

/**
 * The order of a numeric date whose two numbers could both be the month
 * ("05.10.2026", "07/08/2026"), from what else its document says: `settled`
 * is the order its other dates with the same separator take (one has a day
 * over 12), `monthFirst` a hint that the document is from the US.
 *
 * A dot is the day-first convention wherever it is printed, so it reads day
 * first, and nothing turns it month first unsaid. On a US document another
 * dotted date with a day over 12 turns it month first; a US hint alone, or such
 * a date elsewhere ("1.13.2026", maybe a version number), leaves it day first.
 * Either way it is a guess the reader is told about. A slash
 * or a dash follows the other dates, else the hint (month first in the US,
 * day first anywhere else), and then it is a guess too.
 */
export function openDateOrder(
  separator: string,
  {
    monthFirst = false,
    settled = null,
  }: { monthFirst?: boolean; settled?: NumericDateOrder | null } = {},
): { order: NumericDateOrder; guessed: boolean } {
  if (separator === '.') {
    // Turned month first, it is still said: "v1.13.2026" may be a version number.
    if (settled === 'mdy' && monthFirst) {
      return { order: 'mdy', guessed: true };
    }
    return { order: 'dmy', guessed: settled !== 'dmy' && (settled === 'mdy' || monthFirst) };
  }
  if (settled) {
    return { order: settled, guessed: false };
  }
  return { order: monthFirst ? 'mdy' : 'dmy', guessed: true };
}

/** Days a row's date may sit outside the printed period and still count as inside it. */
const PERIOD_SLACK_DAYS = 3;

/**
 * "dmy" or "mdy" for rows whose dates leave the order open ("07/09", "08/04"):
 * the order that puts more of them inside the statement's period, printed in
 * words ("July 09, 2022 to August 08, 2022"). Null when the orders tie.
 */
export function orderWithinPeriod(
  dateTexts: string[],
  period: { from: Date; to: Date } | null,
): NumericDateOrder | null {
  if (!period || dateTexts.length === 0) {
    return null;
  }
  const slack = PERIOD_SLACK_DAYS * 24 * 60 * 60 * 1000;
  const inside = (order: NumericDateOrder) =>
    dateTexts.filter(text => {
      const parts = parseDateParts(text, order);
      const time = parts ? resolveDate(parts, period.to).getTime() : Number.NaN;
      return time >= period.from.getTime() - slack && time <= period.to.getTime() + slack;
    }).length;
  const [dayFirst, monthFirst] = [inside('dmy'), inside('mdy')];
  if (dayFirst === monthFirst) {
    return null;
  }
  return dayFirst > monthFirst ? 'dmy' : 'mdy';
}

const FULL_DATE_PATTERNS = [
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b(?:19|20)\d{2}([/.])\d{1,2}\1\d{1,2}\b/g,
  /\b\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2})\b/g,
  // Spaced, as Czech statements print it: "20. 06. 2023".
  /\b\d{1,2}\. \d{1,2}\. \d{4}\b/g,
  // "1er mai 2026", "1. März 2026", "1.März 2026".
  /\b\d{1,2}(?:\.\s*|(?:er|st|nd|rd|th)?[\s-]+)[a-z]+\.?[\s-]+\d{4}\b/g,
  // "1 de mayo de 2026", "1 de enero del 2026": "de" before the month and before the year.
  /\b\d{1,2}\s+de\s+[a-z]+\s+del?\s+\d{4}\b/g,
  /\b[a-z]+\.?\s+\d{1,2}(?:,?\s+|,)\d{4}\b/g,
  // "JUL 31/24": the month, the day and a two-digit year.
  /\b[a-z]{3}\.?\s+\d{1,2}\/\d{2}\b/g,
  // Glued, as some banks print them: "31AUG23", "02Jul2024".
  /\b\d{1,2}[a-z]{3}(?:\d{4}|\d{2})\b/g,
];

export interface FoundDate {
  date: Date;
  index: number;
  length: number;
}

/** Every date with a year in free text, in order of appearance. */
export function findFullDates(text: string, order: NumericDateOrder): FoundDate[] {
  const folded = foldText(text);
  const found: FoundDate[] = [];
  for (const pattern of FULL_DATE_PATTERNS) {
    for (const match of folded.matchAll(pattern)) {
      const index = match.index ?? 0;
      const overlaps = found.some(
        f => index < f.index + f.length && f.index < index + match[0].length,
      );
      const parts = overlaps ? null : parseDateParts(match[0], order);
      if (parts?.year) {
        found.push({ date: toDate(parts, parts.year), index, length: match[0].length });
      }
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

function toDate(parts: DateParts, year: number): Date {
  return new Date(year, parts.month - 1, parts.day);
}

/**
 * A date without a year takes the year of the statement's latest printed
 * date, or the year before when that would put it more than a month past it
 * (a December row on a statement closed in January).
 */
export function resolveDate(parts: DateParts, anchor: Date | null): Date {
  if (parts.year) {
    return toDate(parts, parts.year);
  }
  const year = anchor?.getFullYear() ?? new Date().getFullYear();
  const date = toDate(parts, year);
  const monthMs = 31 * 24 * 60 * 60 * 1000;
  return anchor && date.getTime() - anchor.getTime() > monthMs ? toDate(parts, year - 1) : date;
}

/**
 * The same day a month earlier, held to that month's last day: 31 March gives
 * 28 (or 29) February, not 3 March, as `setMonth` would roll it over.
 */
export function oneMonthBefore(date: Date): Date {
  const before = new Date(date);
  before.setDate(1);
  before.setMonth(before.getMonth() - 1);
  const lastDay = new Date(before.getFullYear(), before.getMonth() + 1, 0).getDate();
  before.setDate(Math.min(date.getDate(), lastDay));
  return before;
}
