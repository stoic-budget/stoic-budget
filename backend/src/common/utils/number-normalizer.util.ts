/**
 * Normalizes numbers from bank statements
 * - Replaces comma with dot
 * - Removes thousands separators
 * - Converts to number
 */
/** "$", "S$", "€" at the start or the end of the figure. */
const SYMBOL_EDGES = /^[A-Z]{0,3}[$€£¥₸₽₪₹฿]|[$€£¥₸₽₪₹฿]$/g;
/** Real ISO codes only: "REF-2026" or "INV(2)" are not amounts with a sign. */
const ISO_CURRENCIES: ReadonlySet<string> = new Set(Intl.supportedValuesOf('currency'));

/** Takes a currency symbol or ISO code off either end: "USD-12.00", "12- USD". */
function withoutCurrency(text: string): string {
  let rest = text.replace(SYMBOL_EDGES, '');
  if (rest.length > 3 && ISO_CURRENCIES.has(rest.slice(0, 3))) {
    rest = rest.slice(3);
  }
  if (rest.length > 3 && ISO_CURRENCIES.has(rest.slice(-3))) {
    rest = rest.slice(0, -3);
  }
  return rest;
}

export function normalizeNumber(
  value: string | number | null | undefined,
  // A lone dot before three digits: grouping on a bank statement ("1.234"), a
  // decimal point in a table of weights or share counts ("31.103").
  // `minorUnits`: the currency's decimals (ISO 4217); with 3 (KWD, BHD) a lone
  // dot is the decimal point too: "-12.345" is 12 dinars 345 fils.
  {
    loneDotIsDecimal = false,
    minorUnits = 2,
  }: { loneDotIsDecimal?: boolean; minorUnits?: number } = {},
): number | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'number') {
    return value;
  }

  if (typeof value !== 'string') {
    return null;
  }

  // Remove all whitespace (including non-breaking space, used as a thousands separator)
  let normalized = value.replace(/[\s ]/g, '');

  // Unicode minus sign behaves like ASCII minus
  normalized = normalized.replace(/−/g, '-');

  // A currency mark at either end goes first, so a sign behind it still
  // counts: "$-12.00", "USD-12.00", "-12.00€".
  normalized = withoutCurrency(normalized);

  let negative = false;

  // Parenthesised amounts are a common negative-number convention: (100) = -100
  if (/^\(.*\)$/.test(normalized)) {
    negative = true;
    normalized = normalized.slice(1, -1);
  }

  // A dash in place of the cents is none, not a minus: "25,-", "1.234,-", "Fr. 25.--". The
  // separator stays: in "1.234,-" the comma is what makes the dot a grouping.
  normalized = normalized.replace(/(?<=\d)([.,])[-–]{1,2}$/, '$1');

  // Trailing minus: "100-" = -100
  if (normalized.endsWith('-')) {
    negative = true;
    normalized = normalized.slice(0, -1);
  }

  if (normalized.startsWith('-')) {
    negative = true;
    normalized = normalized.slice(1);
  }

  if (/^\d+(\.\d+)?e[+-]?\d+$/i.test(normalized)) {
    return negative ? -Number(normalized) : Number(normalized);
  }

  // A dot closing a word ("Rs.500", "руб.") is no decimal mark. Then only digits, dots and commas stay.
  normalized = normalized.replace(/\p{L}+\./gu, '').replace(/[^\d.,]/g, '');

  if (!normalized) {
    return null;
  }

  const commaCount = (normalized.match(/,/g) || []).length;
  const dotCount = (normalized.match(/\./g) || []).length;

  if (commaCount > 0 && dotCount > 0) {
    // Both separators present: whichever appears last is the decimal separator,
    // the other is thousands grouping.
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  } else if (commaCount === 1 || dotCount === 1) {
    const separator = commaCount === 1 ? ',' : '.';
    const digitsAfter = normalized.length - normalized.indexOf(separator) - 1;
    // A lone separator with exactly 3 digits after it is ambiguous (thousands
    // grouping vs. a 3-decimal currency): grouping, unless it is a dot and the
    // caller says dots are decimals or the currency has 3 decimals. A comma
    // stays grouping there too: "1,500" KWD is 1,500 dinars.
    // "0,125" or "0.125" cannot be grouping: nothing is grouped in front of it.
    const wholeIsZero = /^0*$/.test(normalized.slice(0, normalized.indexOf(separator)));
    const dotIsDecimal = loneDotIsDecimal || minorUnits > 2;
    const grouping = digitsAfter === 3 && !wholeIsZero && !(separator === '.' && dotIsDecimal);
    normalized = grouping ? normalized.replace(separator, '') : normalized.replace(separator, '.');
  } else if (commaCount > 1) {
    // Multiple commas, no dot: all commas are thousands separators.
    normalized = normalized.replace(/,/g, '');
  } else if (dotCount > 1) {
    const parts = normalized.split('.');
    // "1.234.567": every group after the first has three digits, all dots group.
    // Otherwise keep only the last dot as the decimal separator.
    normalized = parts.slice(1).every(part => part.length === 3)
      ? parts.join('')
      : `${parts.slice(0, -1).join('')}.${parts[parts.length - 1]}`;
  }

  const parsed = Number.parseFloat(normalized);

  if (Number.isNaN(parsed)) {
    return null;
  }

  return negative ? -parsed : parsed;
}

export function normalizeNumberAdvanced(
  value: string | number | null | undefined,
  locale = 'en',
): { value: number | null; normalized: string } {
  if (value === null || value === undefined) {
    return { value: null, normalized: '' };
  }

  if (typeof value === 'number') {
    return { value, normalized: String(value) };
  }

  if (typeof value !== 'string') {
    return { value: null, normalized: '' };
  }

  let sanitized = value.replace(/[^\d.,-]/g, '').replace(/\s+/g, '');

  if (locale === 'de' || locale === 'ru') {
    sanitized = sanitized.replace(/\./g, '').replace(/,/g, '.');
  } else {
    if (sanitized.includes(',') && !sanitized.includes('.')) {
      sanitized = sanitized.replace(/,/g, '.');
    } else {
      sanitized = sanitized.replace(/,/g, '');
    }
  }

  const parts = sanitized.split('.');
  if (parts.length > 2) {
    sanitized = `${parts.slice(0, -1).join('')}.${parts[parts.length - 1]}`;
  }

  const num = Number.parseFloat(sanitized);
  return { value: Number.isFinite(num) ? num : null, normalized: sanitized };
}

/**
 * A local date from its parts, or null for a day its month does not have:
 * `new Date` rolls 31 February over to 3 March, which books a misread row on
 * a real but wrong day (#2172).
 */
function realDate(year: number, month: number, day: number, h = 0, m = 0, s = 0): Date | null {
  const date = new Date(year, month - 1, day, h, m, s);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
}

/**
 * Normalizes date strings to Date objects
 */
export function normalizeDate(dateStr: string): Date | null {
  if (!dateStr) {
    return null;
  }

  const trimmed = dateStr.trim();
  // Year first with slashes or dots, "2026/01/15", "2026.1.5": read before the
  // short-year pattern below finds "26/01/15" inside it (#674).
  const yearFirst = trimmed.match(
    /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})(?![\d])(?:\.?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/,
  );
  if (yearFirst) {
    const [year, month, day] = [Number(yearFirst[1]), Number(yearFirst[2]), Number(yearFirst[3])];
    const [hh = '0', mm = '0', ss = '0'] = yearFirst.slice(4).map(part => part ?? '0');
    return realDate(year, month, day, Number(hh), Number(mm), Number(ss));
  }
  // Banks print "0:20:11" (one-digit hour) and "09:22" (no seconds) as well,
  // and "6.1.2025 14:05:00" without the leading zeros.
  const dateTimeMatch = trimmed.match(
    /(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/,
  );
  // An unpadded date without a time goes on to the day-first reading below, which also swaps "5.13.2025".
  const padded = dateTimeMatch && dateTimeMatch[1].length === 2 && dateTimeMatch[2].length === 2;
  if (dateTimeMatch && (padded || dateTimeMatch[4] !== undefined)) {
    const [, dd, mm, yyyy, hh = '00', min = '00', ss = '00'] = dateTimeMatch;
    if (padded) {
      return realDate(Number(yyyy), Number(mm), Number(dd), Number(hh), Number(min), Number(ss));
    }
    // Unpadded with a time: the same swap and check as the day-first reading below.
    const [day, month] =
      Number(mm) > 12 && Number(dd) <= 12 ? [Number(mm), Number(dd)] : [Number(dd), Number(mm)];
    return realDate(Number(yyyy), month, day, Number(hh), Number(min), Number(ss));
  }

  // Try different date formats
  const formats = [
    // DD.MM.YYYY, and D.M.YYYY: dots are day first, which `new Date` below reads month first.
    /(?<!\d)(\d{1,2})\.(\d{1,2})\.(\d{4})/,
    /(\d{4})-(\d{2})-(\d{2})/, // YYYY-MM-DD
    /(\d{2})\/(\d{2})\/(\d{4})/, // DD/MM/YYYY
  ];

  for (const format of formats) {
    const match = dateStr.match(format);
    if (match) {
      if (format === formats[1]) {
        // YYYY-MM-DD
        if (!realDate(Number(match[1]), Number(match[2]), Number(match[3]))) {
          return null;
        }
        const parsed = new Date(dateStr);
        if (!Number.isNaN(parsed.getTime())) {
          return parsed;
        }
        continue;
      }

      // DD.MM.YYYY or DD/MM/YYYY; US statements use MM/DD/YYYY, so swap when
      // the middle component cannot be a month.
      let day = Number(match[1]);
      let month = Number(match[2]);
      const year = Number(match[3]);
      if (month > 12 && day <= 12) {
        [day, month] = [month, day];
      }
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return realDate(year, month, day);
      }
    }
  }

  // DD.MM.YY, day first as with a full dotted year; V8 would read "05.11.25"
  // month first (11 May) and "15.11.25" not at all. A middle part over 12
  // swaps, as for DD.MM.YYYY, and a day the month lacks is not a date. Only
  // with no digit before it: "2025-11-05 10.30.00" ends in a dotted time.
  const dottedShortYear = trimmed.match(
    /(?<![\d.])(\d{1,2})\.(\d{1,2})\.(\d{2})(?![\d.])(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/,
  );
  if (dottedShortYear && !/\d/.test(trimmed.slice(0, dottedShortYear.index))) {
    let [day, month] = [Number(dottedShortYear[1]), Number(dottedShortYear[2])];
    if (month > 12 && day <= 12) {
      [day, month] = [month, day];
    }
    const yy = Number(dottedShortYear[3]);
    const [hh = '0', mm = '0', ss = '0'] = dottedShortYear.slice(4).map(part => part ?? '0');
    const date = new Date(yy <= 49 ? 2000 + yy : 1900 + yy, month - 1, day, +hh, +mm, +ss);
    return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
  }

  // DD/MM/YY (2-digit year)
  const shortYearMatch = trimmed.match(/(?<!\d)(\d{2})\/(\d{2})\/(\d{2})(?!\d)/);
  if (shortYearMatch) {
    const [, dd, mm, yy] = shortYearMatch;
    const year = Number(yy) <= 49 ? 2000 + Number(yy) : 1900 + Number(yy);
    return realDate(year, Number(mm), Number(dd));
  }

  // A bare number is never a date here: V8 reads "2" as February 2001 and
  // "2026" as January 1st, which turns column numbers and years into rows.
  if (/^\d+$/.test(trimmed)) {
    return null;
  }

  // Try direct parsing; reject nonsense years (e.g. "45424" parsed as a year)
  const parsed = new Date(dateStr);
  if (!Number.isNaN(parsed.getTime())) {
    const year = parsed.getFullYear();
    if (year >= 1950 && year <= 2100) {
      return parsed;
    }
  }

  return null;
}
