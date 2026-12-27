import { normalizeNumber } from '../../../common/utils/number-normalizer.util';
import { amountScaleOf } from '../../../contracts/common/currency-minor-units';
import { CURRENCY_ALIASES } from './currency-aliases.helper';

/** ISO 4217 codes in use, as the runtime's ICU knows them: UGX and XOF too, "POS" or "ATM" not. */
const ISO_CODES = new Set(Intl.supportedValuesOf('currency'));
// Lower case still counts for the codes read before #1769; "top" or "all" in a cell is a word.
const ANY_CASE = new Set(['USD', 'EUR', 'KZT', 'RUB']);
const FIGURE = '[-+]?\\s*\\d[\\d\\s.,]*';
const FIGURE_FIRST = new RegExp(`^\\s*${FIGURE}\\s*([A-Za-z]{3})\\s*$`);
const CODE_FIRST = new RegExp(`^\\s*([A-Za-z]{3})\\s*${FIGURE}\\s*$`);
const LONE = /^\s*([A-Za-z]{3})\s*$/;
const DATE = /\d{2}\.\d{2}\.\d{4}/;

/** An ISO code as written: upper case, or one of the four read in any case before #1769. */
const isoCode = (written?: string, anyCase = false): string | undefined => {
  const code = written?.toUpperCase();
  return code && ISO_CODES.has(code) && (anyCase || written === code || ANY_CASE.has(code))
    ? code
    : undefined;
};

/**
 * The code beside a figure: "12,00 GBP", "5,00 gbp", "EUR -45,90". A word before
 * a number ("Top 5", "All 3") is no money, so a code written first must be in capitals.
 */
export const figureCode = (cell: string): string | undefined =>
  isoCode(cell.match(FIGURE_FIRST)?.[1], true) ?? isoCode(cell.match(CODE_FIRST)?.[1]);

/** A cell that is only a code: "USD". Alone, "TRY" or "ALL" may be a word; only a currency column makes it a code. */
const loneCode = (cell: string): string | undefined => isoCode(cell.match(LONE)?.[1]);

/**
 * A column with no heading that holds codes and nothing else but blanks, at
 * least two of them. One word among them ("POS" beside "TRY", "ALL") or a figure
 * ("12.00 GBP", an amount) makes it some other column. Only dated rows count:
 * page 2 repeats the header ("Ccy") among the others (#1769).
 */
export function codeColumn(tableRows: string[][]): number | undefined {
  const rows = tableRows.filter(row => row.some(cell => DATE.test(cell)));
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  for (let index = 0; index < width; index++) {
    const cells = rows.map(row => row[index] ?? '').filter(cell => cell.trim());
    if (cells.length >= 2 && cells.every(cell => loneCode(cell))) {
      return index;
    }
  }
  return undefined;
}

/** One token of letters and digits, not digits alone: what a currency column holds, "USDT" included. */
const CODE_TOKEN = /^(?=.*[A-Z])[A-Z0-9]{2,10}$/;

/**
 * A currency column's cell: a code in any case, a sign or word for one ("US$", "₸", "тенге"),
 * a ticker. A figure with a code ("12,00 GBP") is another amount, not the row's currency.
 */
function columnCurrency(cell: string): string | undefined {
  const written = cell.trim();
  const token = written.toUpperCase();
  return (
    isoCode(written.match(LONE)?.[1], true) ??
    // A bare "$" could be any dollar: the statement's currency says which.
    (written === '$' ? undefined : CURRENCY_ALIASES[written.toLowerCase()]) ??
    (CODE_TOKEN.test(token) ? token : undefined)
  );
}

/** Where the table keeps what says a row's currency. */
type MoneyColumns = { currency?: number; debit?: number; credit?: number };

/**
 * The cells that supply the row's amount: the debit or credit holding a figure,
 * else the only figure in the row.
 */
function amountCells(row: string[], { debit, credit }: MoneyColumns): string[] {
  const sided = [debit, credit]
    .map(index => (index === undefined ? '' : (row[index] ?? '')))
    .filter(cell => normalizeNumber(cell));
  if (sided.length) {
    return sided;
  }
  const figures = row.filter(cell => normalizeNumber(cell) !== null);
  return figures.length === 1 ? figures : [];
}

/**
 * The row's currency: the code beside the amount saved, else its currency column's
 * (headed so, or a column of codes). A code in any other cell belongs to another
 * figure, and text is no currency: the row takes the statement's (#1769).
 */
export function tableRowCurrency(row: string[], columns: MoneyColumns = {}): string | undefined {
  const cell = columns.currency === undefined ? '' : (row[columns.currency] ?? '');
  return amountCells(row, columns).map(figureCode).find(Boolean) ?? columnCurrency(cell);
}

/** A table figure in its currency's decimals: "12.345" dinars is twelve and some fils. */
export const tableFigure = (cell: string, currency: string): number | null =>
  normalizeNumber(cell, { minorUnits: amountScaleOf(currency) });
