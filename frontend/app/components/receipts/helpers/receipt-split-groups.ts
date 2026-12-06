import { minorUnitsOf } from '@/app/lib/currency';

export interface SplitPreviewItem {
  description: string;
  amount: number;
  categoryId: string | null;
}

export interface SplitPreviewPart {
  categoryId: string | null;
  amount: number;
  items: string[];
}

/**
 * What applying the split will book, recomputed as the user moves items between
 * categories. Mirrors the backend's groupLineItemsIntoParts: group by category
 * (a line without one joins the fallback), scale to the transaction's amount in
 * proportion (tax and tips shared by every part) in the currency's digits,
 * rounding residue on the last part.
 */
export function groupSplitItems(
  items: SplitPreviewItem[],
  total: number,
  fallbackCategoryId: string | null = null,
  currency?: string | null,
): SplitPreviewPart[] {
  // Printed digits of the currency (0 for JPY), as the server books a receipt. A bill's payments
  // use `amountScaleOf` (at least 2) instead, as the server does there: do not unify the two.
  const scale = 10 ** minorUnitsOf(currency || 'EUR');
  const round = (value: number) =>
    (Math.sign(value) * Math.round(Math.abs(Number((value * scale).toPrecision(15))))) / scale;
  const groups = new Map<string | null, SplitPreviewPart>();
  for (const item of items) {
    if (!(item.amount > 0)) continue;
    const key = item.categoryId ?? fallbackCategoryId;
    const part = groups.get(key) ?? {
      categoryId: key,
      amount: 0,
      items: [],
    };
    part.amount += item.amount;
    part.items.push(item.description);
    groups.set(key, part);
  }
  const parts = [...groups.values()].sort((a, b) => b.amount - a.amount);
  if (parts.length === 0 || !(total > 0)) return [];

  const factor = total / parts.reduce((sum, part) => sum + part.amount, 0);
  for (const part of parts) part.amount = round(part.amount * factor);
  const sum = parts.reduce((acc, part) => acc + part.amount, 0);
  parts[parts.length - 1].amount = round(parts[parts.length - 1].amount + (total - sum));
  return parts.filter(part => part.amount > 0);
}

/** The parts of the suggestion on screen, with the lines as the user has filed them. */
export const previewParts = (
  items: SplitPreviewItem[],
  split: { total: number; fallbackCategoryId: string | null; currency: string } | null,
): SplitPreviewPart[] =>
  split ? groupSplitItems(items, split.total, split.fallbackCategoryId, split.currency) : [];
