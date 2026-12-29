import { BadRequestException } from '@nestjs/common';
import * as xlsx from 'xlsx';
import { appError } from '../../common/errors/app-error';
import { normalizeDate, normalizeNumber } from '../../common/utils/number-normalizer.util';
import type { BalanceHistoryRow } from './balance-history.service';

/**
 * Header spellings we accept, lower-cased. People bring these files out of
 * their old app or their own spreadsheet, so the column is called whatever
 * that app called it.
 */
const DATE_HEADERS = ['date', 'day', 'дата', 'день', 'период'];
const AMOUNT_HEADERS = ['amount', 'balance', 'value', 'сумма', 'баланс', 'значение'];
const CURRENCY_HEADERS = ['currency', 'валюта'];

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

  const rows = xlsx.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
  const headers = Object.keys(rows[0] ?? {});
  const dateKey = matchHeader(headers, DATE_HEADERS);
  const amountKey = matchHeader(headers, AMOUNT_HEADERS);
  if (!(dateKey && amountKey)) {
    throw new BadRequestException(appError('BALANCE_HISTORY_COLUMNS_MISSING'));
  }
  const currencyKey = matchHeader(headers, CURRENCY_HEADERS);
  // Amounts are read a second time, unparsed: in a CSV the library takes the
  // comma of "1234,56" for grouping. Dates stay on the first read.
  const raw = xlsx.read(buffer, { type: 'buffer', raw: true, codepage: 65001 });
  const amounts = xlsx.utils.sheet_to_json<Record<string, unknown>>(raw.Sheets[raw.SheetNames[0]], {
    defval: null,
  });

  const points: BalanceHistoryRow[] = [];
  for (const [index, row] of rows.entries()) {
    const date = toDate(row[dateKey]);
    const amount = toAmount(amounts[index]?.[amountKey]);
    if (!date || amount === null) {
      continue;
    }
    const currency = currencyKey ? String(row[currencyKey] ?? '').trim() : '';
    points.push({
      date: toDateOnly(date),
      amount,
      currency: currency || undefined,
    });
  }

  if (points.length === 0) {
    throw new BadRequestException(appError('BALANCE_HISTORY_EMPTY'));
  }
  return points;
}

/** A cell a spreadsheet already understood as a day, or a date someone typed. */
function toDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  return normalizeDate(String(value ?? ''));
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
