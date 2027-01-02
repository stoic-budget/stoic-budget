import {
  normalizeNumber,
  normalizeNumberAdvanced,
  normalizeDate,
} from '@/common/utils/number-normalizer.util';

describe('normalizeNumber', () => {
  it('keeps a sign written after a currency mark (#635)', () => {
    expect(normalizeNumber('$-12.00')).toBe(-12);
    expect(normalizeNumber('USD -12.00')).toBe(-12);
    expect(normalizeNumber('S$-5.50')).toBe(-5.5);
    expect(normalizeNumber('-12,00€')).toBe(-12);
    expect(normalizeNumber('12.00 EUR')).toBe(12);
    expect(normalizeNumber('AB-123')).toBe(123);
    // Three capitals that are no currency stay text, as before.
    expect(normalizeNumber('ABC-123')).toBe(123);
    expect(normalizeNumber('REF-2026')).toBe(2026);
    expect(normalizeNumber('12- USD')).toBe(-12);
  });

  it('returns null for null/undefined', () => {
    expect(normalizeNumber(null)).toBeNull();
    expect(normalizeNumber(undefined)).toBeNull();
  });

  it('returns number input unchanged', () => {
    expect(normalizeNumber(42.5)).toBe(42.5);
    expect(normalizeNumber(0)).toBe(0);
    expect(normalizeNumber(-10)).toBe(-10);
  });

  it('returns null for non-string non-number input', () => {
    expect(normalizeNumber({} as any)).toBeNull();
  });

  it('parses simple number string', () => {
    expect(normalizeNumber('123.45')).toBe(123.45);
  });

  it('replaces comma with dot (EU decimal)', () => {
    expect(normalizeNumber('123,45')).toBe(123.45);
  });

  it('removes spaces (thousands separator)', () => {
    expect(normalizeNumber('1 234 567')).toBe(1234567);
  });

  it('handles comma-as-thousands + dot-as-decimal (US)', () => {
    // "1,234.56" → commas replaced to dots → "1.234.56" → multiple dots handling
    expect(normalizeNumber('1,234.56')).toBe(1234.56);
  });

  it('handles multiple dots — keeps last as decimal', () => {
    expect(normalizeNumber('1.234.56')).toBe(1234.56);
  });

  it('reads dots between three-digit groups as grouping only', () => {
    expect(normalizeNumber('1.234.567')).toBe(1234567);
  });

  it('never reads a separator after a zero as grouping', () => {
    expect(normalizeNumber('0,125')).toBe(0.125);
    expect(normalizeNumber('0.125')).toBe(0.125);
  });

  it('strips non-numeric chars', () => {
    expect(normalizeNumber('$1,234.56')).toBe(1234.56);
  });

  it('handles negative numbers', () => {
    expect(normalizeNumber('-500.25')).toBe(-500.25);
  });

  it('returns null for completely invalid string', () => {
    expect(normalizeNumber('abc')).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(normalizeNumber('')).toBeNull();
  });

  it('treats a lone comma thousands group as grouping, not a decimal', () => {
    expect(normalizeNumber('1,234')).toBe(1234);
  });

  it('treats a lone dot thousands group as grouping, not a decimal', () => {
    expect(normalizeNumber('1.234')).toBe(1234);
  });

  it('still treats a lone comma with 2 digits as a decimal', () => {
    expect(normalizeNumber('12,34')).toBe(12.34);
  });

  it('handles trailing-minus negative notation', () => {
    expect(normalizeNumber('100-')).toBe(-100);
  });

  it.each([
    ['25,-', 25],
    ['1.234,-', 1234],
    ["1'000.-", 1000],
    ['12,–', 12],
    ['12,- €', 12],
    ['1 200,- CZK', 1200],
    ['-25,-', -25],
    ['(25,-)', -25],
    ['Fr. 25.--', 25],
    ['25,--', 25],
  ])('reads a dash in place of the cents as none, not a minus: %s', (text, amount) => {
    expect(normalizeNumber(text)).toBe(amount);
  });

  it('keeps the comma that makes the dot a grouping when a lone dot is a decimal', () => {
    expect(normalizeNumber('1.234,-', { loneDotIsDecimal: true })).toBe(1234);
    expect(normalizeNumber('2.500,- €', { minorUnits: 3 })).toBe(2500);
  });

  it('still reads a minus after the cents as one', () => {
    expect(normalizeNumber('12,00-')).toBe(-12);
  });

  it('handles parenthesised negative notation', () => {
    expect(normalizeNumber('(100.50)')).toBe(-100.5);
  });

  it('handles unicode minus sign', () => {
    expect(normalizeNumber('−100')).toBe(-100);
  });

  it('handles negative number with thousands grouping', () => {
    expect(normalizeNumber('-1,234.56')).toBe(-1234.56);
  });

  it('reads a lone dot before three digits as the decimal point of a 3-decimal currency (#1139)', () => {
    expect(normalizeNumber('-12.345', { minorUnits: 3 })).toBe(-12.345);
    expect(normalizeNumber('1.500', { minorUnits: 3 })).toBe(1.5);
    expect(normalizeNumber('1,234.567', { minorUnits: 3 })).toBe(1234.567);
    // A comma before three digits is still its thousands: "1,500" is 1,500 dinars.
    expect(normalizeNumber('1,500', { minorUnits: 3 })).toBe(1500);
  });

  it('keeps two-decimal and zero-decimal grouping as it was (#1139)', () => {
    for (const minorUnits of [undefined, 2, 0]) {
      const options = minorUnits === undefined ? undefined : { minorUnits };
      expect(normalizeNumber('1.500', options)).toBe(1500);
      expect(normalizeNumber('1,500', options)).toBe(1500);
      expect(normalizeNumber('-12.34', options)).toBe(-12.34);
    }
  });
});

describe('normalizeNumberAdvanced', () => {
  it('returns null value for null/undefined', () => {
    expect(normalizeNumberAdvanced(null)).toEqual({ value: null, normalized: '' });
    expect(normalizeNumberAdvanced(undefined)).toEqual({ value: null, normalized: '' });
  });

  it('returns number input unchanged', () => {
    expect(normalizeNumberAdvanced(42)).toEqual({ value: 42, normalized: '42' });
  });

  it('parses with German/Russian locale (dot=thousands, comma=decimal)', () => {
    expect(normalizeNumberAdvanced('1.234,56', 'de')).toEqual({
      value: 1234.56,
      normalized: '1234.56',
    });
    expect(normalizeNumberAdvanced('1.234,56', 'ru')).toEqual({
      value: 1234.56,
      normalized: '1234.56',
    });
  });

  it('parses with English locale (comma=thousands)', () => {
    expect(normalizeNumberAdvanced('1,234.56', 'en')).toEqual({
      value: 1234.56,
      normalized: '1234.56',
    });
  });

  it('handles comma-only as decimal in English locale', () => {
    // "1,56" with no dot → comma treated as decimal
    expect(normalizeNumberAdvanced('1,56', 'en')).toEqual({
      value: 1.56,
      normalized: '1.56',
    });
  });

  it('returns null for invalid input', () => {
    expect(normalizeNumberAdvanced({} as any)).toEqual({ value: null, normalized: '' });
  });
});

describe('normalizeDate', () => {
  it.each([
    '31.02.2026',
    '30.02.2026 10:15',
    '31/04/2026',
    '29/02/2026',
    '31/06/26',
    '2026-02-31',
  ])('reads %s, a day its month does not have, as no date (#2172)', text => {
    expect(normalizeDate(text)).toBeNull();
  });

  it('still reads the last day of each month, 29 February of a leap year included (#2172)', () => {
    const day = (date: Date | null) =>
      date && [date.getFullYear(), date.getMonth() + 1, date.getDate()];
    expect(day(normalizeDate('28.02.2026'))).toEqual([2026, 2, 28]);
    expect(day(normalizeDate('29/02/2028'))).toEqual([2028, 2, 29]);
    expect(day(normalizeDate('30/04/26'))).toEqual([2026, 4, 30]);
    expect(day(normalizeDate('31.12.2026 23:59'))).toEqual([2026, 12, 31]);
    // A clock time a zone skips on its spring-forward night is still that day.
    expect(day(normalizeDate('29.03.2026 02:30'))).toEqual([2026, 3, 29]);
  });

  it('returns null for empty/falsy input', () => {
    expect(normalizeDate('')).toBeNull();
    expect(normalizeDate(null as any)).toBeNull();
  });

  it('parses DD.MM.YYYY format', () => {
    const result = normalizeDate('25.04.2026');
    expect(result).not.toBeNull();
    expect(result!.getFullYear()).toBe(2026);
    expect(result!.getMonth()).toBe(3); // April
    expect(result!.getDate()).toBe(25);
  });

  it('parses DD.MM.YYYY HH:MM:SS format', () => {
    const result = normalizeDate('25.04.2026 14:30:00');
    expect(result).not.toBeNull();
    expect(result!.getHours()).toBe(14);
    expect(result!.getMinutes()).toBe(30);
  });

  it('keeps the time of a dotted date printed without leading zeros', () => {
    expect(normalizeDate('6.1.2025 14:05:00')).toEqual(new Date(2025, 0, 6, 14, 5, 0));
    expect(normalizeDate('5.11.2025 9:22')).toEqual(new Date(2025, 10, 5, 9, 22, 0));
    // A middle part over 12 swaps, as without the time; an impossible day is no date.
    expect(normalizeDate('5.13.2025 14:05')).toEqual(new Date(2025, 4, 13, 14, 5, 0));
    expect(normalizeDate('45.1.2025 10:00')).toBeNull();
  });

  it('parses a one-digit hour and a time without seconds', () => {
    // Kaspi prints "08.12.2025 0:20:11", Bereke "27.11.2025 09:22".
    expect(normalizeDate('08.12.2025 0:20:11')).toEqual(new Date(2025, 11, 8, 0, 20, 11));
    expect(normalizeDate('27.11.2025 09:22')).toEqual(new Date(2025, 10, 27, 9, 22, 0));
  });

  it('reads a dotted date with a one-digit day or month day first, as with two digits', () => {
    // V8 reads "5.11.2025" month first (11 May); dots are a day-first spelling.
    expect(normalizeDate('5.11.2025')).toEqual(new Date(2025, 10, 5));
    expect(normalizeDate('1.02.2026')).toEqual(new Date(2026, 1, 1));
    expect(normalizeDate('01.2.2026')).toEqual(new Date(2026, 1, 1));
    expect(normalizeDate('Paid 5.11.2025')).toEqual(new Date(2025, 10, 5));
    // Not read at all before; a middle part over 12 still swaps, as for padded dates.
    expect(normalizeDate('13.5.2025')).toEqual(new Date(2025, 4, 13));
    expect(normalizeDate('5.13.2025')).toEqual(new Date(2025, 4, 13));
  });

  it('does not read a bare number as a date', () => {
    // V8 parses "2" as 2001-02-01 — a column-numbering cell became a row.
    expect(normalizeDate('2')).toBeNull();
    expect(normalizeDate('2026')).toBeNull();
  });

  it('parses YYYY-MM-DD format', () => {
    const result = normalizeDate('2026-04-25');
    expect(result).not.toBeNull();
    expect(result!.getFullYear()).toBe(2026);
  });

  it('parses DD/MM/YYYY format', () => {
    const result = normalizeDate('25/04/2026');
    expect(result).not.toBeNull();
    expect(result!.getMonth()).toBe(3); // April
  });

  it('parses DD/MM/YY with 2-digit year (<=49 → 2000s)', () => {
    const result = normalizeDate('25/04/26');
    expect(result).not.toBeNull();
    expect(result!.getFullYear()).toBe(2026);
  });

  it('parses DD/MM/YY with 2-digit year (>49 → 1900s)', () => {
    const result = normalizeDate('25/04/95');
    expect(result).not.toBeNull();
    expect(result!.getFullYear()).toBe(1995);
  });

  it('reads a dotted two-digit year day first, as a full dotted year', () => {
    const day = (date: Date | null) => date && [date.getFullYear(), date.getMonth() + 1, date.getDate()];
    expect(day(normalizeDate('05.11.25'))).toEqual([2025, 11, 5]);
    expect(day(normalizeDate('5.11.25'))).toEqual([2025, 11, 5]);
    expect(day(normalizeDate('15.11.25'))).toEqual([2025, 11, 15]);
    expect(day(normalizeDate('Paid 05.11.25'))).toEqual([2025, 11, 5]);
    expect(day(normalizeDate('31.12.95'))).toEqual([1995, 12, 31]);
    // A middle part over 12 swaps, as for DD.MM.YYYY.
    expect(day(normalizeDate('05.13.25'))).toEqual([2025, 5, 13]);
    // A day the month lacks is not a date; a leap day only in a leap year.
    expect(normalizeDate('31.02.25')).toBeNull();
    expect(day(normalizeDate('29.02.24'))).toEqual([2024, 2, 29]);
    expect(normalizeDate('29.02.25')).toBeNull();
    // A time after it is kept, as for DD.MM.YYYY.
    expect(normalizeDate('05.11.25 14:30')?.getHours()).toBe(14);
    // A dotted time after another date is not a short-year date.
    expect(normalizeDate('2025-11-05 10.30.00')).toBeNull();
    expect(normalizeDate('Nov 5, 2025 10.30.00')).toBeNull();
    // Full years and year-first dates are read as before.
    expect(day(normalizeDate('05.11.2025'))).toEqual([2025, 11, 5]);
    expect(day(normalizeDate('2025.11.05'))).toEqual([2025, 11, 5]);
  });

  it('reads year-first dates, not a short year found inside them (#674)', () => {
    const day = (date: Date | null) => date && [date.getFullYear(), date.getMonth() + 1, date.getDate()];
    expect(day(normalizeDate('2026/01/15'))).toEqual([2026, 1, 15]);
    expect(day(normalizeDate('2026.1.5'))).toEqual([2026, 1, 5]);
    expect(normalizeDate('2026/02/30')).toBeNull();
    // Not at the start: the short year is not found inside it either.
    expect(day(normalizeDate('Saldo 2026/01/15'))).toEqual([2026, 1, 15]);
    // A time after it is kept, as for day-first dates.
    expect(normalizeDate('2026/01/15 10:30')?.getHours()).toBe(10);
    expect(day(normalizeDate('15/01/26'))).toEqual([2026, 1, 15]);
  });

  it('returns null for garbage input', () => {
    expect(normalizeDate('not a date')).toBeNull();
  });
});
