import { groupLineItemsIntoParts } from '@/app/lib/contracts/money/split';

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
  // The very function the server books the split with, from the money core.
  return groupLineItemsIntoParts(
    items.map(item => ({
      description: item.description,
      amount: item.amount,
      categoryId: item.categoryId,
    })),
    total,
    fallbackCategoryId,
    currency,
  );
}

/** The parts of the suggestion on screen, with the lines as the user has filed them. */
export const previewParts = (
  items: SplitPreviewItem[],
  split: { total: number; fallbackCategoryId: string | null; currency: string } | null,
): SplitPreviewPart[] =>
  split ? groupSplitItems(items, split.total, split.fallbackCategoryId, split.currency) : [];
