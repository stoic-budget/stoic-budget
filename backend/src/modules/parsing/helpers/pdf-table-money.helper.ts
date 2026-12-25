import { normalizeNumber } from '../../../common/utils/number-normalizer.util';
import { amountScaleOf } from '../../../contracts/common/currency-minor-units';
import { CURRENCY_CODES } from './statement-currency-codes.helper';

const CODE = '(USD|EUR|KZT|RUB)';
const FIGURE = '[-+]?[\\d\\s.,]+';

/** A cell about money: a code, alone or beside a figure. A sentence that mentions one is not. */
export const MONEY_CODE_CELL = new RegExp(
  `^\\s*(?:${FIGURE}\\s*)?${CODE}(?:\\s*${FIGURE})?\\s*$`,
  'i',
);

/** A currency column's cell holds a known code alone: "POS" or "ATM" there is none. */
const codeCell = (value: string) => {
  const code = value.trim().toUpperCase();
  return CURRENCY_CODES.has(code) ? code : undefined;
};

/**
 * The mapped currency column's code, otherwise the code of a money cell. A
 * mapped cell that holds no code ("Kartenzahlung ACME Store" in a column
 * guessed wrongly) is no currency: the row takes the statement's (#1769).
 */
export function tableRowCurrency(row: string[], mapped?: number): string | undefined {
  const value = mapped === undefined ? undefined : row[mapped];
  // "100,00 USD" mapped as the currency cell is its code, not the whole cell.
  const code = value ? (value.match(MONEY_CODE_CELL)?.[1] ?? codeCell(value)) : undefined;
  if (code) {
    return code.toUpperCase();
  }
  for (const cell of row) {
    const match = cell.match(MONEY_CODE_CELL);
    if (match) {
      return match[1].toUpperCase();
    }
  }
  return undefined;
}

/** A table figure in its currency's decimals: "12.345" dinars is twelve and some fils. */
export const tableFigure = (cell: string, currency: string): number | null =>
  normalizeNumber(cell, { minorUnits: amountScaleOf(currency) });
