import type { DataSource } from 'typeorm';
import { localDay } from '../../../common/recurrence/date-only';
import { appDefaultCurrency, currencyOrOwn } from '../../../common/utils/currency.util';
import { normalizeDate, normalizeNumber } from '../../../common/utils/number-normalizer.util';
import { loadWorkspaceCurrency } from '../../../common/utils/workspace-time-zone.util';
import { Workspace } from '../../../entities/workspace.entity';

const CURRENCY_SYMBOLS: Record<string, string> = {
  $: 'USD',
  '€': 'EUR',
  '₽': 'RUB',
  '₸': 'KZT',
  '£': 'GBP',
  '¥': 'JPY',
};

export const isBlank = (value: string | undefined | null): boolean =>
  value === undefined || value === null || String(value).trim() === '';

/**
 * «1 500,50 ₸», «1.234,56», «$1,234», «(100)», «100-», «12%» → число; символ валюты отдельно.
 * With both separators the last one is the decimal; a lone comma before three digits
 * groups thousands, a lone dot before three digits stays a decimal point («31.103 g»).
 */
export function parseImportNumber(raw: string): { value: number | null; currency: string | null } {
  const text = String(raw ?? '').trim();
  if (!text) {
    return { value: null, currency: null };
  }
  let currency: string | null = null;
  let cleaned = text;
  for (const [symbol, code] of Object.entries(CURRENCY_SYMBOLS)) {
    if (cleaned.includes(symbol)) {
      currency = code;
      cleaned = cleaned.split(symbol).join('');
    }
  }
  const code = /(?:^|\s)([A-Za-z]{3})(?:\s|$)/.exec(cleaned);
  if (code && !/^\d/.test(code[1])) {
    currency = currency ?? code[1].toUpperCase();
    cleaned = cleaned.replace(code[0], ' ');
  }
  cleaned = cleaned.replace(/%/g, '').trim();
  return { value: normalizeNumber(cleaned, { loneDotIsDecimal: true }), currency };
}

/**
 * The currency a row states itself, never a fallback: its currency column, else a
 * code or an unshared symbol in the amount cell ("$" and "¥" are several currencies).
 */
export function statedCurrency(column: string, amountCell: string): string | null {
  const written = normalizeCurrencyCode(column);
  if (written || /[$¥]/.test(amountCell)) {
    return knownCurrency(written);
  }
  return knownCurrency(parseImportNumber(amountCell).currency);
}

/** Any three letters read as a code; only a real one may re-denominate a record. */
const knownCurrency = (code: string | null): string | null =>
  code && Intl.supportedValuesOf('currency').includes(code) ? code : null;

/** Order of day and month in numeric dates such as `03/04/2026`. */
export type DateOrder = 'dmy' | 'mdy';

const NUMERIC_DATE = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?:[ T].*)?$/;

/**
 * The day/month order of a date column. One value that reads only one way
 * (`13/01/2026` or `01/13/2026`) settles it; a column where every value reads
 * both ways, or where both kinds occur, gives null.
 */
export function detectDateOrder(values: string[]): DateOrder | null {
  let dayFirst = false;
  let monthFirst = false;
  for (const value of values) {
    const match = NUMERIC_DATE.exec(String(value ?? '').trim());
    if (match) {
      dayFirst ||= Number(match[1]) > 12;
      monthFirst ||= Number(match[2]) > 12;
    }
  }
  if (dayFirst === monthFirst) {
    return null;
  }
  return dayFirst ? 'dmy' : 'mdy';
}

/** `03/04/26` in the given order as an ISO date; null for an impossible day such as 31/02. */
function numericDateIso(match: RegExpExecArray, order: DateOrder): string | null {
  const [first, second] = [Number(match[1]), Number(match[2])];
  const [day, month] = order === 'mdy' ? [second, first] : [first, second];
  const year =
    match[3].length === 2
      ? (Number(match[3]) < 70 ? 2000 : 1900) + Number(match[3])
      : Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.toISOString().slice(0, 10)
    : null;
}

/**
 * ISO date from text or an Excel serial; null when it is not a date. `order`
 * reads numeric dates of a column whose day/month order is known.
 */
export function parseImportDate(raw: string, order?: DateOrder | null): string | null {
  const text = String(raw ?? '').trim();
  if (!text) {
    return null;
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) {
    return `${iso[1]}-${iso[2]}-${iso[3]}`;
  }
  const numeric = order ? NUMERIC_DATE.exec(text) : null;
  if (numeric && order) {
    return numericDateIso(numeric, order);
  }
  const serial = Number(text);
  if (Number.isFinite(serial) && serial > 15_000 && serial < 80_000) {
    return new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000).toISOString().slice(0, 10);
  }
  const date = normalizeDate(text);
  // `normalizeDate` builds local midnight: its day is read with local parts, not as a UTC instant.
  return date && !Number.isNaN(date.getTime()) ? localDay(date) : null;
}

const TRUE_WORDS = ['true', 'yes', 'y', '1', 'да', '+', '✓', '✔', 'x'];
const FALSE_WORDS = ['false', 'no', 'n', '0', 'нет', '-', '—', '✗', '✘', ''];

export function parseImportBoolean(raw: string): boolean | null {
  const text = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (TRUE_WORDS.includes(text)) {
    return true;
  }
  if (FALSE_WORDS.includes(text)) {
    return false;
  }
  return null;
}

export const normalizeCurrencyCode = (raw: string | null | undefined): string | null => {
  const text = String(raw ?? '')
    .trim()
    .toUpperCase();
  return /^[A-Z]{3}$/.test(text) ? text : null;
};

/** Case-insensitive, punctuation-insensitive key for names. */
export const nameKey = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * The period a transactions import is held to, or null for the whole sheet.
 * One end alone holds only that end; ends given the wrong way round are swapped.
 */
export function importPeriod(
  options: { dateFrom?: string | null; dateTo?: string | null } | null | undefined,
): { from: string | null; to: string | null } | null {
  const from = options?.dateFrom || null;
  const to = options?.dateTo || null;
  if (!(from || to)) {
    return null;
  }
  return from && to && from > to ? { from: to, to: from } : { from, to };
}

/**
 * The currency an import's rows are in when the file does not say: the workspace's own, and the
 * installation default only when the workspace's cannot be read.
 */
export async function importCurrency(
  dataSource: DataSource,
  workspaceId: string,
  given: string | null | undefined,
): Promise<string> {
  const own = currencyOrOwn(given, '');
  if (own) return own;
  const workspace = await loadWorkspaceCurrency(
    dataSource.getRepository(Workspace),
    workspaceId,
    true,
  );
  return workspace ?? appDefaultCurrency();
}
