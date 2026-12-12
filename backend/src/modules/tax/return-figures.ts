import { MONEY_SCALE } from '../../common/utils/money-scale.util';
import type { ReturnTotals } from './return-totals';

/** A return's totals as it is read: unknown while a row of its period has no exchange rate. */
export function figuresOf(totals: ReturnTotals) {
  const unknown = totals.missingRates.length > 0;
  return {
    outputTax: unknown ? null : totals.outputTax,
    inputTax: unknown ? null : totals.inputTax,
    netPayable: unknown ? null : totals.netPayable,
  };
}

/** The same figures as a stored return answers them: decimal strings at the columns' scale. */
export function recordFiguresOf(totals: ReturnTotals) {
  const { outputTax, inputTax, netPayable } = figuresOf(totals);
  const text = (value: number | null) => value?.toFixed(MONEY_SCALE.scale) ?? null;
  return {
    outputTax: text(outputTax),
    inputTax: text(inputTax),
    netPayable: text(netPayable),
  };
}
