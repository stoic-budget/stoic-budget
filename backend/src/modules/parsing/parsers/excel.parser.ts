import * as fs from 'fs';
import * as xlsx from 'xlsx';
import { appDefaultCurrency } from '../../../common/utils/currency.util';
import { assertSafeZipDecompressionRatio } from '../../../common/utils/zip-bomb-guard.util';
import { type BankName, FileType } from '../../../entities/statement.entity';
import type { DecimalMark } from '../../entity-imports/apps/app-amounts';
import { decimalMarkCheck } from '../helpers/decimal-mark-check.helper';
import { detectDateOrder, parseNumericDate } from '../helpers/numeric-date.helper';
import { amountSidesCheck, sideColumn } from '../helpers/tabular-columns.helper';
import { joinTwoRowHeader } from '../helpers/tabular-header-rows.helper';
import type { ParsedStatement, ParsedTransaction } from '../interfaces/parsed-statement.interface';
import { BaseTabularParser } from './base-tabular.parser';

type ExcelCellValue = string | number | boolean | Date | null;
type ExcelRow = ExcelCellValue[];

// `sheetRows` (below) only skips converting rows into JS objects — the xlsx
// library still fully inflates every ZIP entry before that cap ever applies,
// so it does NOT bound decompression cost. assertSafeZipDecompressionRatio
// runs first and does: no real bank statement's worksheet XML compresses at
// anywhere near a decompression-bomb ratio.
const MAX_SHEET_ROWS = 50_000;

export class ExcelParser extends BaseTabularParser {
  async canParse(
    _bankName: BankName,
    fileType: FileType,
    _filePath: string,
    _cachedText?: string,
  ): Promise<boolean> {
    // CSV is CsvParser's job: xlsx.readFile reads CSV files without an
    // explicit encoding, garbling any non-ASCII (Cyrillic) text, and its
    // auto-number-conversion misreads a comma-decimal amount like "1500,00"
    // as 150000. CsvParser reads UTF-8 explicitly and leaves amounts as
    // strings for the shared normalizer to parse correctly.
    return fileType === FileType.XLSX;
  }

  async parse(
    filePath: string,
    _cachedText?: string,
    _ocrConfidence?: number,
    accountCurrency?: string,
    decimalMark?: DecimalMark,
  ): Promise<ParsedStatement> {
    assertSafeZipDecompressionRatio(fs.readFileSync(filePath));
    // Deliberately NOT raw:false. sheet_to_json returns the raw underlying
    // value for a cell regardless of whether it's a genuinely date-typed
    // cell or a plain untyped number (Excel stores both as a numeric serial
    // day-count either way) — e.g. 45306 for both. raw:false would format
    // only the properly-typed case into a date string; an untyped serial
    // number (common in exports that never bothered to set a date format)
    // would instead be stringified through "General" format ("45306"),
    // which normalizeCellDate's string fallback then correctly rejects as
    // implausible rather than misreading it as a date. Reading the raw
    // number and letting normalizeCellDate's own serial-date branch
    // (below, via parseRow) interpret it handles both cases uniformly.
    const workbook = xlsx.readFile(filePath, { sheetRows: MAX_SHEET_ROWS });
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    // A merged "Amount" over "Debit | Credit": the two header rows read as one (#1772).
    const joined = joinTwoRowHeader(
      xlsx.utils.sheet_to_json<ExcelCellValue[]>(worksheet, { header: 1, defval: '' }),
      cells => this.mapColumns(cells),
    );
    const data = joined.rows;

    if (data.length < 2) {
      // Rows on a later sheet: not an empty file, and the person can pick them up.
      const elsewhere = workbook.SheetNames.slice(1).some(
        name =>
          xlsx.utils
            .sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, blankrows: false })
            .filter(row => row.some(cell => String(cell ?? '').trim() !== '')).length > 1,
      );
      throw new Error(
        elsewhere
          ? 'Excel file has no data rows on its first sheet'
          : 'Excel file is empty or has no data rows',
      );
    }

    if (data.length >= MAX_SHEET_ROWS) {
      this.logger.warn(
        `Sheet hit the ${MAX_SHEET_ROWS}-row parse cap — rows beyond that were not read`,
      );
    }

    // Real statements often have title/summary rows above the transaction
    // table, so scan for the header row instead of assuming row 0.
    // The joined row is the header, though the upper row alone may score the same.
    const headerRow = joined.headerIndex === null ? this.findHeaderRow(data) : null;
    const headerIndex = joined.headerIndex ?? headerRow?.index ?? 0;
    const headers = (data[headerIndex] || []).map(h => String(h).toLowerCase().trim());
    const rows = data.slice(headerIndex + 1);
    // A side column is read as nothing else, as for CSV (#1133).
    const guessedMapping = headerRow?.mapping ?? this.mapColumns(headers);
    const side = sideColumn(headers, rows, guessedMapping, cell =>
      Boolean(this.normalizeCellDate(cell)),
    );
    const columnMapping =
      side === undefined
        ? guessedMapping
        : {
            ...this.mapColumns(headers.map((header, index) => (index === side ? '' : header))),
            direction: side,
          };

    // A currency the file states sits above the table, in upper case: a word in a
    // row is not one (#675). None stated leaves it to the wallet, then the workspace.
    const headerSample = data
      // Through the header row: "AMOUNT (EUR)" states it too.
      .slice(0, Math.max(headerIndex, 0) + 1)
      .map(r => (r || []).join(' '))
      .join(' ');
    const detectedCurrency = this.detectCurrency(headerSample, { caseSensitive: true }) ?? '';

    // Extract metadata from first few rows or filename
    const metadata = this.extractMetadata(filePath, data, detectedCurrency);

    // Day and month order is the file's, decided once from the whole date
    // column, as for CSV: text dates are not read row by row (#674).
    const dateIndex = columnMapping.date;
    const dateOrder =
      dateIndex === undefined
        ? 'dmy'
        : (detectDateOrder(rows.map(row => String(row?.[dateIndex] ?? ''))) ?? 'dmy');

    // Extract transactions
    const reading = this.amountReading(
      rows,
      columnMapping,
      accountCurrency,
      decimalMark,
      detectedCurrency,
    );
    const transactions: ParsedTransaction[] = [];

    for (const row of rows) {
      if (!row || row.length === 0) {
        continue;
      }

      const transaction = this.parseRow(
        row,
        columnMapping,
        index =>
          index === dateIndex && typeof row[index] === 'string'
            ? (parseNumericDate(row[index] as string, dateOrder) ?? row[index])
            : row[index],
        'Excel',
        detectedCurrency,
        'credit',
        reading,
      );
      if (transaction) {
        transactions.push(transaction);
      }
    }

    // No period printed above the table: the span of the rows, not today.
    const times = transactions
      .map(transaction => transaction.transactionDate.getTime())
      .filter(time => !Number.isNaN(time));
    if (!this.extractDateRangeFromData(data).from && times.length) {
      metadata.dateFrom = new Date(Math.min(...times));
      metadata.dateTo = new Date(Math.max(...times));
    }

    const question = decimalMarkCheck(
      reading.askAbout,
      transactions,
      accountCurrency,
      reading.decimalMark,
    );
    const amountIndex = columnMapping.amount;
    const sides = amountSidesCheck(
      columnMapping,
      transactions,
      amountIndex === undefined ? [] : rows.map(row => row?.[amountIndex]),
    );
    return {
      metadata,
      transactions,
      dataLines: rows.filter(row => row?.some(cell => String(cell ?? '').trim() !== '')).length,
      ...((sides || question) && { checks: [sides, question].filter(check => check !== null) }),
    };
  }
  private extractMetadata(
    _filePath: string,
    data: ExcelRow[],
    detectedCurrency = appDefaultCurrency(),
  ): ParsedStatement['metadata'] {
    // Try to extract from first rows or use defaults
    const accountNumber = this.extractAccountNumberFromData(data) || 'Unknown';
    const dateRange = this.extractDateRangeFromData(data);
    const headerInfo = this.extractHeaderFromRows(data as Array<string[] | undefined>);
    const localeInfo = this.detectLocale(
      [headerInfo.rawHeader, ...data.slice(0, 3).map(row => (row || []).join(' '))]
        .filter(Boolean)
        .join(' '),
    );

    return {
      accountNumber,
      dateFrom: dateRange.from || new Date(),
      dateTo: dateRange.to || new Date(),
      currency: detectedCurrency,
      rawHeader: headerInfo.rawHeader,
      normalizedHeader: headerInfo.normalizedHeader,
      locale: localeInfo.locale !== 'unknown' ? localeInfo.locale : undefined,
    };
  }

  private extractAccountNumberFromData(data: ExcelRow[]): string | null {
    // Look in first few rows
    for (let i = 0; i < Math.min(5, data.length); i++) {
      const row = data[i];
      if (row) {
        const text = row.join(' ');
        const account = this.extractAccountNumber(text);
        if (account) {
          return account;
        }
      }
    }
    return null;
  }

  private extractDateRangeFromData(data: ExcelRow[]): {
    from: Date | null;
    to: Date | null;
  } {
    // Look for date range in first few rows
    for (let i = 0; i < Math.min(5, data.length); i++) {
      const row = data[i];
      if (row) {
        const text = row.join(' ');
        const range = this.extractDateRange(text);
        if (range.from && range.to) {
          return range;
        }
      }
    }
    return { from: null, to: null };
  }
}
