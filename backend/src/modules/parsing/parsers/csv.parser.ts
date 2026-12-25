import csv = require('csv-parser');

import * as fs from 'fs';
import { Readable } from 'stream';
import { type BankName, FileType } from '../../../entities/statement.entity';
import type { DecimalMark } from '../../entity-imports/apps/app-amounts';
import { decimalMarkCheck } from '../helpers/decimal-mark-check.helper';
import { detectDateOrder, numericDateCell } from '../helpers/numeric-date.helper';
import { tabularAmount } from '../helpers/tabular-amount.helper';
import {
  amountSidesCheck,
  descriptionAsPayee,
  mostCommonCurrency,
  sideColumn,
} from '../helpers/tabular-columns.helper';
import { joinTwoRowHeader } from '../helpers/tabular-header-rows.helper';
import { decodeUnlabelledText } from '../helpers/text-encoding.helper';
import type { ParsedStatement, ParsedTransaction } from '../interfaces/parsed-statement.interface';
import { BaseTabularParser } from './base-tabular.parser';
import { type CsvPreset, findCsvPreset, presetColumnMapping } from './csv-presets';

const HEADER_SCAN_ROWS = 40;
export class CsvParser extends BaseTabularParser {
  async canParse(
    bankName: BankName,
    fileType: FileType,
    filePath: string,
    cachedText?: string,
  ): Promise<boolean> {
    return fileType === FileType.CSV;
  }

  async parse(
    filePath: string,
    cachedText?: string,
    _ocrConfidence?: number,
    accountCurrency?: string,
    decimalMark?: DecimalMark,
  ): Promise<ParsedStatement> {
    // Decoded once, whatever the bank saved it in (#637): UTF-16, 1251, 1252…
    const text = decodeUnlabelledText(fs.readFileSync(filePath));
    // A merged "Amount" over "Debit | Credit", saved as CSV: read as one header row (#1772).
    const read = await this.readRows(text);
    const joined = joinTwoRowHeader(read, cells => this.mapColumns(cells));
    const { rows } = joined;
    const { headerIndex, headers, preset, columnMapping, recognised } = this.locateHeader(
      rows,
      joined.headerIndex,
    );
    // A currency the file states sits above the table, in upper case: a word in a
    // row ("Try Fitness") is not Turkish lira (#675). None stated leaves it empty,
    // so the statement's own (its wallet's) and then the workspace's apply.
    const above = rows.slice(0, Math.max(headerIndex, 0)).flat().join(' ');
    const detectedCurrency = this.detectCurrency(above, { caseSensitive: true }) ?? '';
    const dataRows = rows.slice(headerIndex + 1);

    // Day and month order is a property of the file, not of each row: decided
    // once from every date in the column, so "01/05" and "01/13" in one Chase
    // export are both read month-first.
    const dateIndex = columnMapping.date;
    const dateOrder =
      dateIndex === undefined
        ? 'dmy'
        : (detectDateOrder(dataRows.map(row => row[dateIndex] ?? '')) ??
          preset?.dateOrder ??
          'dmy');

    const reading = {
      ...this.amountReading(
        dataRows,
        columnMapping,
        accountCurrency,
        decimalMark,
        preset?.currency ?? detectedCurrency,
      ),
      invertSign: preset?.amountSign === 'inverted',
    };
    const transactions: ParsedTransaction[] = [];
    // The file's own rows: the fee rows booked beside them say nothing of its currency or sides.
    const own: ParsedTransaction[] = [];
    for (const row of dataRows) {
      const transaction = this.parseRow(
        row,
        columnMapping,
        index => (index === dateIndex ? numericDateCell(row[index] ?? '', dateOrder) : row[index]),
        preset ? `CSV:${preset.name}` : 'CSV',
        preset?.currency ?? detectedCurrency,
        'credit',
        reading,
      );
      if (transaction) {
        own.push(transaction);
        transactions.push(
          transaction,
          ...this.feeRow(transaction, row, columnMapping, reading, preset?.name),
        );
      }
    }

    // CSV exports rarely print the period, so it is the span of the rows.
    // Read dates only: a row with an unreadable one is counted as lost later.
    const times = transactions
      .map(transaction => transaction.transactionDate.getTime())
      .filter(time => !Number.isNaN(time));
    const dateFrom = times.length ? new Date(Math.min(...times)) : new Date();
    const dateTo = times.length ? new Date(Math.max(...times)) : dateFrom;

    const amountIndex = columnMapping.amount;
    const sides = amountSidesCheck(
      columnMapping,
      own,
      amountIndex === undefined ? [] : dataRows.map(row => row[amountIndex]),
      preset?.amountSign === 'inverted' ? 'debit' : undefined,
    );
    const question = decimalMarkCheck(
      reading.askAbout,
      transactions,
      accountCurrency,
      reading.decimalMark,
    );
    // A joined header keeps the text of the row read as the header before: its
    // layout key and locale stay what they were (#1772).
    const headerText = (
      joined.headerIndex === null ? headers : this.locateHeader(read, null).headers
    )
      .join(' ')
      .trim();
    const normalizedHeader = this.normalizeHeader(headerText);
    const localeInfo = this.detectLocale(headerText);
    return {
      metadata: {
        accountNumber: 'Unknown',
        dateFrom,
        dateTo,
        currency:
          (columnMapping.currency !== undefined ? mostCommonCurrency(own) : null) ??
          preset?.currency ??
          detectedCurrency,
        institution: preset?.name,
        rawHeader: headerText || undefined,
        normalizedHeader: normalizedHeader || undefined,
        locale: localeInfo.locale !== 'unknown' ? localeInfo.locale : undefined,
      },
      transactions,
      // Lines under the header with anything in them: none means the file held no
      // rows at all, not rows the reader failed to understand. With no header
      // recognised, the first line is as likely a row as a header, so it counts.
      dataLines: (recognised ? dataRows : rows).filter(row => row.some(cell => cell.trim() !== ''))
        .length,
      ...((sides || question) && { checks: [sides, question].filter(check => check !== null) }),
    };
  }

  /**
   * The fee a preset's Fee column prints beside a row (Revolut: "Amount -100.00,
   * Fee 2.00"), as money out of its own on the row's day, paid to the bank whose
   * export it is, as the PDF reader books it (#1831). None when the file has no
   * such column or the fee is nothing.
   */
  private feeRow(
    transaction: ParsedTransaction,
    row: string[],
    columnMapping: Record<string, number>,
    reading: { decimalMark?: DecimalMark },
    bank?: string,
  ): ParsedTransaction[] {
    const feeIndex = columnMapping.fee;
    const fee =
      feeIndex === undefined
        ? null
        : tabularAmount(row[feeIndex], transaction.currency, reading.decimalMark);
    // A row whose date is lost is counted once, not once more for its fee.
    if (!fee || Number.isNaN(transaction.transactionDate.getTime())) {
      return [];
    }
    return [
      {
        transactionDate: transaction.transactionDate,
        counterpartyName: bank || transaction.counterpartyName,
        paymentPurpose: `Fee: ${transaction.counterpartyName}`,
        // A fee printed below zero is one given back.
        ...(fee > 0 ? { debit: fee } : { credit: -fee }),
        currency: transaction.currency,
      },
    ];
  }

  private readRows(text: string): Promise<string[][]> {
    return new Promise((resolve, reject) => {
      const rows: string[][] = [];
      Readable.from([text])
        .pipe(csv({ separator: this.detectSeparator(text), headers: false }))
        .on('data', (row: Record<string, string>) => rows.push(Object.values(row)))
        .on('end', () => resolve(rows))
        .on('error', reject);
    });
  }

  /**
   * Many exports put account details, the period or a balance above the
   * transaction table (DKB, ING DE). The header is the first row matching a
   * known bank layout, else the row the generic guesser scores highest, else
   * the first row.
   */
  private locateHeader(
    rows: string[][],
    joinedAt: number | null,
  ): {
    headerIndex: number;
    headers: string[];
    preset: CsvPreset | null;
    columnMapping: Record<string, number>;
    /** A known layout or the guesser matched a header row, rather than the first row by default. */
    recognised: boolean;
  } {
    const normalize = (row: string[]) =>
      row.map(cell =>
        cell
          .replace(/^\uFEFF/, '')
          .toLowerCase()
          .trim(),
      );

    const scanned = rows.slice(0, HEADER_SCAN_ROWS);
    for (let index = 0; index < scanned.length; index++) {
      const headers = normalize(scanned[index]);
      const preset = findCsvPreset(headers);
      if (preset) {
        return {
          headerIndex: index,
          headers,
          preset,
          columnMapping: presetColumnMapping(preset, headers),
          recognised: true,
        };
      }
    }

    // A joined two-row header is the header, though its upper row alone may score the same.
    const guessed =
      joinedAt === null ? this.findHeaderRow(scanned.map(normalize), HEADER_SCAN_ROWS) : null;
    const headerIndex = joinedAt ?? guessed?.index ?? 0;
    const headers = normalize(rows[headerIndex] ?? []);
    // A side column is read as nothing else: "Debit/Credit" is no money column,
    // "Transaction Type" no purpose.
    const guessedMapping = guessed?.mapping ?? this.mapColumns(headers);
    const side = sideColumn(headers, rows.slice(headerIndex + 1), guessedMapping, cell =>
      Boolean(this.normalizeCellDate(cell)),
    );
    const mapping =
      side === undefined
        ? guessedMapping
        : {
            ...this.mapColumns(headers.map((header, index) => (index === side ? '' : header))),
            direction: side,
          };
    return {
      headerIndex,
      headers,
      preset: null,
      columnMapping: descriptionAsPayee(headers, mapping, rows.slice(headerIndex + 1)),
      recognised: joinedAt !== null || guessed !== null,
    };
  }

  private detectSeparator(content: string): string {
    // Vote over the first lines, not just the first: a preamble line such as
    // "Account statement" has no separator at all. The separator is on
    // (nearly) every line; ties go to ';' because comma-decimal files carry
    // commas inside amounts too.
    const lines = content
      .split(/\r?\n/)
      .filter(line => line.trim())
      .slice(0, 20);
    const candidates = [';', ',', '\t'];
    const votes = candidates.map(
      separator => lines.filter(line => line.includes(separator)).length,
    );
    const best = Math.max(...votes);
    return best > 0 ? candidates[votes.indexOf(best)] : ',';
  }
}
