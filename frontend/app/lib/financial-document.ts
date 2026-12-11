export type FinancialDocumentStatus = 'draft' | 'needs_review' | 'approved' | 'submitted' | 'paid';

export interface ReceiptLineItem {
  description: string;
  amount: number;
}

export interface ReceiptParsedDataLike {
  amount?: number | string | null;
  vendor?: string | null;
  lineItems?: ReceiptLineItem[] | null;
}

/** The receipt's own line items. A total is not an item, so none means an empty list. */
export const normalizeReceiptLineItems = (
  parsedData?: ReceiptParsedDataLike | null,
): ReceiptLineItem[] => {
  const lineItems = parsedData?.lineItems;
  return Array.isArray(lineItems) ? lineItems.filter(item => Number.isFinite(item.amount)) : [];
};
