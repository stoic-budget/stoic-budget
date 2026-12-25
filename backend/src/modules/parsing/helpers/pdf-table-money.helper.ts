import { normalizeNumber } from '../../../common/utils/number-normalizer.util';
import { amountScaleOf } from '../../../contracts/common/currency-minor-units';

/** ISO 4217 codes in use, as the runtime's ICU knows them: UGX and XOF too, "POS" or "ATM" not. */
const ISO_CODES = new Set(Intl.supportedValuesOf('currency'));
// Lower case still counts for the codes read before #1769; "top" or "all" in a cell is a word.
const ANY_CASE = new Set(['USD', 'EUR', 'KZT', 'RUB']);
const FIGURE = '[-+]?[\\d\\s.,]+';
const MONEY_CELL = new RegExp(`^\\s*(?:${FIGURE}\\s*)?([A-Za-z]{3})(?:\\s*${FIGURE})?\\s*$`);

/** The code of a cell about money: a code, alone or beside a figure. A sentence that mentions one has none. */
export function moneyCellCode(cell: string): string | undefined {
  const written = cell.match(MONEY_CELL)?.[1];
  const code = written?.toUpperCase();
  if (!(code && ISO_CODES.has(code))) {
    return undefined;
  }
  return written === code || ANY_CASE.has(code) ? code : undefined;
}

/** One token of letters and digits: what a currency column holds, a ticker ("USDT") included. */
const CODE_TOKEN = /^[A-Z0-9]{2,10}$/;

/**
 * The row's currency. A column headed as the currency gives its code, ticker or
 * not; otherwise only a money cell's code counts, in whichever column it sits.
 * Text ("Kartenzahlung ACME Store") is no currency: the row takes the
 * statement's (#1769).
 */
export function tableRowCurrency(row: string[], namedColumn?: number): string | undefined {
  const named = namedColumn === undefined ? '' : (row[namedColumn] ?? '');
  const token = named.trim().toUpperCase();
  return (
    moneyCellCode(named) ??
    (CODE_TOKEN.test(token) ? token : undefined) ??
    row.map(moneyCellCode).find(Boolean)
  );
}

/** A table figure in its currency's decimals: "12.345" dinars is twelve and some fils. */
export const tableFigure = (cell: string, currency: string): number | null =>
  normalizeNumber(cell, { minorUnits: amountScaleOf(currency) });
