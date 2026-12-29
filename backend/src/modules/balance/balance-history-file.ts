import { BadRequestException } from '@nestjs/common';
import * as xlsx from 'xlsx';
import { appError } from '../../common/errors/app-error';
import { normalizeDate, normalizeNumber } from '../../common/utils/number-normalizer.util';
import {
  type DateOrder,
  detectDateOrder,
  parseImportDate,
} from '../entity-imports/helpers/import-values';
import type { BalanceHistoryRow } from './balance-history.service';

/**
 * Header spellings we accept, lower-cased. People bring these files out of
 * their old app or their own spreadsheet, so the column is called whatever
 * that app called it.
 */
const DATE_HEADERS = ['date', 'day', 'дата', 'день', 'период'];
const AMOUNT_HEADERS = ['amount', 'balance', 'value', 'сумма', 'баланс', 'значение'];
const CURRENCY_HEADERS = ['currency', 'валюта'];
/** How far down a title and notes above the table may reach. */
const HEADER_SEARCH_ROWS = 20;

/**
 * The dated balances in a CSV or spreadsheet.
 *
 * Rows without both a date and an amount are skipped rather than refused: an
 * export usually carries a total row or a note at the bottom, and throwing the
 * whole file away over it would send the user back to editing by hand.
 */
export function readBalanceHistoryFile(file: Buffer): BalanceHistoryRow[] {
  // Excel's "CSV UTF-8" starts with a byte order mark. Told the file is
  // UTF-8, the library cut three characters off the first header ("Date"
  // read as "te") and decoded the rest twice, garbling Cyrillic headers.
  const buffer = withoutUtf8Bom(file);
  // cellDates, or a spreadsheet hands back its own serial numbers for days;
  // codepage, or a CSV is read as Windows-1252 and non-Latin headers arrive
  // as mojibake that matches nothing.
  const workbook = xlsx.read(buffer, { type: 'buffer', cellDates: true, codepage: 65001 });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) {
    throw new BadRequestException(appError('BALANCE_HISTORY_EMPTY'));
  }

  const rows = xlsx.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: null,
    range: headerRow(sheet),
  });
  const headers = Object.keys(rows[0] ?? {});
  const dateKey = matchHeader(headers, DATE_HEADERS);
  const amountKey = matchHeader(headers, AMOUNT_HEADERS);
  if (!(dateKey && amountKey)) {
    throw new BadRequestException(appError('BALANCE_HISTORY_COLUMNS_MISSING'));
  }
  const currencyKey = matchHeader(headers, CURRENCY_HEADERS);
  // Amounts and typed dates are read a second time, unparsed: in a CSV the
  // library takes the comma of "1234,56" for grouping, and reads "05/11/25"
  // month first while "15/11/25" stays text. A real spreadsheet date cell
  // comes from the first read.
  const raw = xlsx.read(buffer, { type: 'buffer', raw: true, codepage: 65001 });
  const rawSheet = raw.Sheets[raw.SheetNames[0]];
  const unparsed = xlsx.utils.sheet_to_json<Record<string, unknown>>(rawSheet, {
    defval: null,
    range: headerRow(rawSheet),
  });

  // A typed "11/05/2025" is read in the order the column shows: US when some
  // middle part is over 12, day first when some first part is, as an import
  // from another app is. A column that never shows either is read day first.
  const order = detectDateOrder(
    unparsed
      .map(entry => entry[dateKey])
      .filter((value): value is string => typeof value === 'string'),
  );

  const points: BalanceHistoryRow[] = [];
  for (const [index, row] of rows.entries()) {
    const date = toDay(unparsed[index]?.[dateKey], row[dateKey], order);
    const amount = toAmount(unparsed[index]?.[amountKey]);
    if (!date || amount === null) {
      continue;
    }
    const currency = currencyKey ? String(row[currencyKey] ?? '').trim() : '';
    points.push({
      date,
      amount,
      currency: currency || undefined,
    });
  }

  if (points.length === 0) {
    throw new BadRequestException(appError('BALANCE_HISTORY_EMPTY'));
  }
  return points;
}

/**
 * The day of a date someone typed, read as written in the column's order (an
 * ISO day that doesn't exist is no day), or else of the cell a spreadsheet
 * already understood as a day.
 */
function toDay(typed: unknown, parsed: unknown, order: DateOrder | null): string | null {
  if (typeof typed === 'string' && typed.trim()) {
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typed.trim());
    if (iso) {
      const [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
      const date = new Date(year, month - 1, day);
      return date.getMonth() === month - 1 && date.getDate() === day ? toDateOnly(date) : null;
    }
    const read = parseImportDate(typed, order ?? 'dmy');
    // A numeric date that doesn't exist ("31/02/2025") is no day, not the
    // one the library rolls it into.
    if (read || /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(typed.trim())) {
      return read;
    }
  }
  if (parsed instanceof Date) {
    return Number.isNaN(parsed.getTime()) ? null : toDateOnly(parsed);
  }
  const read = normalizeDate(String(parsed ?? ''));
  return read ? toDateOnly(read) : null;
}

/**
 * The sheet row that holds the headings: the first of the top rows naming a
 * date and an amount column. An export often puts a title or a blank line
 * above the table. Without one, the first row, as before.
 */
function headerRow(sheet: xlsx.WorkSheet): number | undefined {
  // Only the top rows are read: a sheet's full width times its length can be large.
  const range = xlsx.utils.decode_range(sheet['!ref'] ?? 'A1');
  const top = range.s.r;
  range.e.r = Math.min(range.e.r, top + HEADER_SEARCH_ROWS - 1);
  const lines = xlsx.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: null,
    blankrows: true,
    range,
  });
  const found = lines.findIndex(line => {
    const cells = line.map(cell => String(cell ?? ''));
    return Boolean(matchHeader(cells, DATE_HEADERS) && matchHeader(cells, AMOUNT_HEADERS));
  });
  return found > 0 ? top + found : undefined;
}

function withoutUtf8Bom(file: Buffer): Buffer {
  return file[0] === 0xef && file[1] === 0xbb && file[2] === 0xbf ? file.subarray(3) : file;
}

/** A number cell as the number it is; typed text is read as a statement figure. */
function toAmount(value: unknown): number | null {
  if (typeof value === 'number') {
    return value;
  }
  const text = String(value ?? '').trim();
  // A CSV cell the library left as text: a number written with an exponent is still a number.
  return /^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/i.test(text) ? Number(text) : normalizeNumber(text);
}

function matchHeader(headers: string[], accepted: string[]): string | null {
  return headers.find(header => accepted.includes(header.trim().toLowerCase())) ?? null;
}

/** Local parts, not the UTC ones: the file means the day it says. */
function toDateOnly(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
