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
