import { normalizeNumber } from '../../../common/utils/number-normalizer.util';
import { amountScaleOf } from '../../../contracts/common/currency-minor-units';

const CODE = '(USD|EUR|KZT|RUB)';
const FIGURE = '[-+]?[\\d\\s.,]+';

/** A cell about money: a code, alone or beside a figure. A sentence that mentions one is not. */
export const MONEY_CODE_CELL = new RegExp(
  `^\\s*(?:${FIGURE}\\s*)?${CODE}(?:\\s*${FIGURE})?\\s*$`,
  'i',
);

/** The mapped currency column's value, otherwise the code of a money cell. */
export function tableRowCurrency(row: string[], mapped?: number): string | undefined {
  const value = mapped === undefined ? undefined : row[mapped];
  if (value) {
    // "100,00 USD" mapped as the currency cell is its code, not the whole cell.
    return (value.match(MONEY_CODE_CELL)?.[1] ?? value).toUpperCase();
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
