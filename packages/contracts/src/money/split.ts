import { minorUnitsOf } from '../common/currency-minor-units';
import { roundToCurrency } from './minor';

export interface SplitLineItem {
  description: string;
  amount: number;
  categoryId: string | null;
}

export interface SplitPart {
  categoryId: string | null;
  amount: number;
  items: string[];
}

/**
 * Groups receipt lines by category and scales them to the transaction's amount
 * in proportion, so tax, tips and rounding (what the lines do not add up to) are
 * shared by every group, and lines that add up to more are scaled down alike.
 * Items without a category join the fallback category.
 */
export function groupLineItemsIntoParts(
  items: SplitLineItem[],
  total: number,
  fallbackCategoryId: string | null,
  currency?: string | null,
): SplitPart[] {
  // In the digits the split's own check takes: whole yen, three for dinars.
  const round = (value: number) => roundToCurrency(value, currency || 'EUR');
  const groups = new Map<string | null, SplitPart>();
  for (const item of items) {
    if (!(item.amount > 0)) continue;
    const key = item.categoryId ?? fallbackCategoryId;
    const part = groups.get(key) ?? { categoryId: key, amount: 0, items: [] };
    part.amount += item.amount;
    part.items.push(item.description);
    groups.set(key, part);
  }
  const parts = [...groups.values()].sort((a, b) => b.amount - a.amount);
  if (parts.length === 0 || !(total > 0)) return [];

  const factor = total / parts.reduce((sum, part) => sum + part.amount, 0);
  for (const part of parts) part.amount = round(part.amount * factor);
  // Rounding residue goes to the last part so the parts sum to the total.
  const sum = parts.reduce((acc, part) => acc + part.amount, 0);
  parts[parts.length - 1].amount = round(parts[parts.length - 1].amount + (total - sum));
  return parts.filter(part => part.amount > 0);
}

/** To `digits` decimals, without the float tail (12.345 * 1000 is 12344.999…). */
const roundTo = (value: number, digits: number): number =>
  Math.round(Number((value * 10 ** digits).toPrecision(15))) / 10 ** digits;

/**
 * Whether the parts of a split add up to the total, as the server checks it:
 * within one minor unit of the currency (a cent, a fils, a whole yen), the
 * drift rounded too, since |99.99 − 100| is 0.010000000000005 in binary floating
 * point and would reject the very boundary the tolerance exists to accept.
 */
export function checkSplit(
  total: number,
  amounts: number[],
  currency: string | null | undefined,
): { partsTotal: number; remaining: number; balanced: boolean } {
  const partsTotal = roundToCurrency(
    amounts.reduce((sum, amount) => sum + amount, 0),
    currency,
  );
  const unit = 10 ** -minorUnitsOf(currency);
  return {
    partsTotal,
    remaining: roundToCurrency(total - partsTotal, currency),
    balanced: roundToCurrency(Math.abs(partsTotal - total), currency) <= unit,
  };
}

/** Even split in the currency's minor units, the remainder absorbed by the last row. */
export function distributeEvenAmounts(total: number, count: number, digits = 2): string[] {
  const scale = 10 ** digits;
  const base = Math.floor(Number(((total * scale) / count).toPrecision(15))) / scale;
  const values = Array.from({ length: count }, () => base.toFixed(digits));
  values[count - 1] = roundTo(total - base * (count - 1), digits).toFixed(digits);
  return values;
}
