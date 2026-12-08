import { formatDay } from '../../../contracts/money/day';

const HEADER_MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

/**
 * The RFC 2822 `Date:` header as `YYYY-MM-DD`; the raw header is kept when it does not parse.
 * The day is the one the sender's clock shows, as written in the header with its own offset:
 * "Tue, 1 Dec 2026 23:30:00 -0500" is the 1st, not the 2nd it is in UTC.
 */
export function normalizeDateHeader(dateHeader: string | undefined): string | undefined {
  if (!dateHeader) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateHeader)) return dateHeader;
  const parsed = new Date(dateHeader);
  if (Number.isNaN(parsed.getTime())) return dateHeader;
  const written = /\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})\s+\d{2}:\d{2}/.exec(dateHeader);
  const month = written ? HEADER_MONTHS.indexOf(written[2].toLowerCase()) : -1;
  if (written && month >= 0) {
    const day = new Date(Date.UTC(Number(written[3]), month, Number(written[1])));
    if (day.getUTCDate() === Number(written[1])) return formatDay(day);
  }
  return formatDay(parsed);
}
