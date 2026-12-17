import { resolveReceiptMerchantLabel } from '@/app/lib/receipt-merchant';

export interface ReceiptDocument {
  id: string;
  source?: string;
  statementId?: string | null;
  transactionId?: string | null;
  /** Approval booked `transactionId` itself; null when approved before the app kept it. */
  createdTransaction?: boolean | null;
  subject: string;
  sender: string;
  receivedAt: string;
  status: string;
  /** The stored files, the receipt itself first. */
  metadata?: { attachments?: Array<{ mimeType?: string }> } | null;
  parsedData?: {
    amount?: number | string | null;
    currency?: string;
    vendor?: string;
    date?: string;
    category?: string;
    categoryId?: string;
    lineItems?: Array<{ description: string; amount?: number }>;
  };
  /** Resolved by the API from `parsedData.categoryId`; absent when none is picked. */
  category?: { id: string; name: string; color: string | null; icon: string | null } | null;
  tags?: Array<{ id: string; name: string; color: string | null }>;
}

/** The document types a receipt's file can have; an e-invoice's XML has none. */
type ReceiptFormat = 'pdf' | 'image';

interface ReceiptMappedParsedData {
  amount?: number;
  currency?: string;
  vendor?: string;
  date?: string;
  category?: string;
  categoryId?: string;
  lineItems?: Array<{ description: string; amount?: number }>;
}

export interface ReceiptMappedStatement {
  id: string;
  statementId?: string | null;
  source: 'scan';
  receiptSource?: string;
  fileName: string;
  subject: string;
  sender: string;
  status: string;
  totalTransactions: number;
  totalDebit: number;
  totalCredit: null;
  exported: null;
  paid: null;
  createdAt: string;
  processedAt: undefined;
  statementDateFrom: string;
  statementDateTo: null;
  bankName: string;
  fileType: string;
  receiptFormat: ReceiptFormat | null;
  currency: string;
  user: null;
  errorMessage: string | null;
  receivedAt: string;
  parsedData?: ReceiptMappedParsedData;
  category?: { id: string; name: string; color: string | null; icon: string | null } | null;
  tags?: Array<{ id: string; name: string; color: string | null }>;
  expenseOnDelete?: ExpenseOnDelete;
}

/**
 * What deleting the receipt does to its expense: `deleted` when approval
 * booked it, `ask` when the receipt was approved before the app kept that.
 * A row it was attached to (a bank or manual row) stays, and is not mentioned.
 */
export type ExpenseOnDelete = 'deleted' | 'ask';

const expenseOnDeleteOf = (receipt: ReceiptDocument): ExpenseOnDelete | undefined => {
  if (!receipt.transactionId || receipt.createdTransaction === false) {
    return undefined;
  }
  return receipt.createdTransaction ? 'deleted' : 'ask';
};

const VENDOR_BANK_PATTERNS: { pattern: RegExp; bankName: string }[] = [
  { pattern: /\bkaspi\b/i, bankName: 'kaspi' },
  { pattern: /каспи/i, bankName: 'kaspi' },
  { pattern: /\bbereke\b/i, bankName: 'bereke_new' },
  { pattern: /береке/i, bankName: 'bereke_new' },
  { pattern: /\bhalyk\b/i, bankName: 'halyk' },
  { pattern: /халык/i, bankName: 'halyk' },
  { pattern: /\bhapoalim\b/i, bankName: 'hapoalim' },
];

const detectBankFromVendor = (vendor?: string | null): string | null => {
  if (!vendor) {
    return null;
  }
  for (const { pattern, bankName } of VENDOR_BANK_PATTERNS) {
    if (pattern.test(vendor)) {
      return bankName;
    }
  }
  return null;
};

const parseAmountValue = (value?: number | string | null) => {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const parsed = typeof value === 'string' ? Number(value) : value;
  return Number.isFinite(parsed) ? parsed : null;
};

const receiptFormatOf = (receipt: ReceiptDocument): ReceiptFormat | null => {
  const mimeType = receipt.metadata?.attachments?.[0]?.mimeType;
  if (mimeType === 'application/pdf') {
    return 'pdf';
  }
  return mimeType?.startsWith('image/') ? 'image' : null;
};

export const hasReceiptAmount = (receipt: ReceiptDocument): boolean => {
  if (parseAmountValue(receipt.parsedData?.amount ?? null) !== null) {
    return true;
  }
  // Scan receipts with a linked statement (e.g. bank statement PDFs uploaded via scan)
  // should be shown even without a parsed receipt amount.
  return receipt.source === 'scan' && !!receipt.statementId;
};

export const mapReceiptToStatement = (
  receipt: ReceiptDocument,
  ownCurrency: string,
): ReceiptMappedStatement | null => {
  const amount = parseAmountValue(receipt.parsedData?.amount ?? null);
  // Allow scan receipts with a linked statement even without a parsed amount
  if (amount === null && !(receipt.source === 'scan' && receipt.statementId)) {
    return null;
  }

  return {
    id: receipt.id,
    statementId: receipt.statementId ?? null,
    source: 'scan',
    receiptSource: receipt.source,
    fileName: resolveReceiptMerchantLabel({
      vendor: receipt.parsedData?.vendor,
      sender: receipt.sender,
      subject: receipt.subject,
      fallback: 'Receipt',
    }),
    subject: receipt.subject,
    sender: receipt.sender,
    status: receipt.status,
    totalTransactions: 0,
    totalDebit: amount ?? 0,
    totalCredit: null,
    exported: null,
    paid: null,
    createdAt: receipt.receivedAt,
    processedAt: undefined,
    statementDateFrom: receipt.parsedData?.date || receipt.receivedAt,
    statementDateTo: null,
    bankName: detectBankFromVendor(receipt.parsedData?.vendor) ?? 'receipt',
    fileType: 'receipt',
    receiptFormat: receiptFormatOf(receipt),
    currency: receipt.parsedData?.currency || ownCurrency,
    user: null,
    errorMessage: receipt.status === 'failed' ? 'Failed to parse' : null,
    receivedAt: receipt.receivedAt,
    category: receipt.category,
    tags: receipt.tags,
    expenseOnDelete: expenseOnDeleteOf(receipt),
    parsedData: {
      amount: amount ?? undefined,
      currency: receipt.parsedData?.currency,
      vendor: receipt.parsedData?.vendor,
      date: receipt.parsedData?.date,
      category: receipt.parsedData?.category,
      categoryId: receipt.parsedData?.categoryId,
      lineItems: receipt.parsedData?.lineItems,
    },
  };
};

export const mapReceiptsToStatements = (
  receipts: ReceiptDocument[],
  ownCurrency: string,
): ReceiptMappedStatement[] => {
  return receipts.flatMap(receipt => {
    const mapped = mapReceiptToStatement(receipt, ownCurrency);
    return mapped ? [mapped] : [];
  });
};
