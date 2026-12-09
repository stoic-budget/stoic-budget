// Pure helper functions and types for the Statement Edit page

import type {
  StatementParsingDetails as ContractStatementParsingDetails,
  ListedTransactions,
  TransactionCategorySource,
} from '@/app/lib/contracts';
import { formatDay } from '@/app/lib/contracts/money/day';
import { minorUnitsOf } from '@/app/lib/currency';
import { resolveLocaleTag, toDate } from '@/app/lib/user-format';
import { formatStoredDate } from '@/app/lib/user-format-store';

export interface CategoryOption {
  id: string;
  name: string;
  type?: 'income' | 'expense';
  isEnabled?: boolean;
  source?: 'system' | 'user' | 'parsing';
  isSystem?: boolean;
  children?: CategoryOption[];
}

export interface Transaction {
  id: string;
  transactionDate: string;
  /** Confirmed by a person; only confirmed rows count in any number. */
  isVerified?: boolean;
  documentNumber?: string;
  counterpartyName: string;
  counterpartyBin?: string;
  counterpartyAccount?: string;
  counterpartyBank?: string;
  debit?: number;
  credit?: number;
  paymentPurpose: string;
  currency?: string;
  exchangeRate?: number;
  amountForeign?: number;
  categoryId?: string;
  branchId?: string;
  walletId?: string;
  article?: string;
  comments?: string;
  transactionType: 'income' | 'expense';
  category?: {
    id: string;
    name: string;
    isEnabled?: boolean;
    source?: 'system' | 'user' | 'parsing';
    isSystem?: boolean;
  };
  branch?: { id: string; name: string };
  wallet?: { id: string; name: string };
  payee?: { id: string; name: string };
  /** Which step set the category; with `isVerified` it tells a suggestion from a decision. */
  categorySource?: TransactionCategorySource | null;
  transferPairId?: string | null;
}

/**
 * A row of `GET /transactions` as the edit page holds it: amounts as numbers
 * (the API sends decimal strings), absent values as undefined.
 */
export function toEditableTransaction(row: ListedTransactions[number]): Transaction {
  const amount = (value: string | null) => (value === null ? undefined : Number(value));
  const text = (value: string | null) => value ?? undefined;
  return {
    id: row.id,
    transactionDate: row.transactionDate,
    isVerified: row.isVerified,
    documentNumber: text(row.documentNumber),
    counterpartyName: row.counterpartyName,
    counterpartyBin: text(row.counterpartyBin),
    counterpartyAccount: text(row.counterpartyAccount),
    counterpartyBank: text(row.counterpartyBank),
    debit: amount(row.debit),
    credit: amount(row.credit),
    paymentPurpose: row.paymentPurpose,
    currency: row.currency,
    exchangeRate: amount(row.exchangeRate),
    amountForeign: amount(row.amountForeign),
    categoryId: text(row.categoryId),
    branchId: text(row.branchId),
    walletId: text(row.walletId),
    article: text(row.article),
    comments: text(row.comments),
    transactionType: row.transactionType,
    category: row.category ?? undefined,
    branch: row.branch ?? undefined,
    wallet: row.wallet ?? undefined,
    payee: row.payee ?? undefined,
    categorySource: row.categorySource ?? null,
    transferPairId: row.transferPairId,
  };
}

/** The parser's notes, as `GET /statements/:id` sends them. */
export type StatementParsingDetails = ContractStatementParsingDetails;

export interface Statement {
  id: string;
  fileName: string;
  fileType: string;
  status: string;
  totalTransactions: number;
  categoryId?: string | null;
  category?: {
    id: string;
    name: string;
    isEnabled?: boolean;
    source?: 'system' | 'user' | 'parsing';
    isSystem?: boolean;
  } | null;
  statementDateFrom?: string | null;
  statementDateTo?: string | null;
  balanceStart?: number | string | null;
  balanceEnd?: number | string | null;
  currency?: string;
  /** The account it belongs to. */
  walletId?: string | null;
  parsingDetails?: StatementParsingDetails | null;
}

export const normalizeDateInput = (value?: string | Date | null): string => {
  if (!value) {
    return '';
  }
  const date = typeof value === 'string' ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? '' : formatDay(date);
};

export const normalizeNumberInput = (value?: number | string | null): string => {
  if (value === null || value === undefined) {
    return '';
  }
  return typeof value === 'string' ? value : value.toString();
};

export const parseNullableNumber = (value: string): number | null => {
  if (value.trim() === '') {
    return null;
  }
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export const resolveLocale = (locale: string): string => {
  return resolveLocaleTag(locale);
};

export const isIdEmpty = (id?: string | null): boolean =>
  !id || id === 'null' || id === 'undefined' || id === '0' || id === '';

export const filterEnabledCategories = (items: CategoryOption[]): CategoryOption[] => {
  return items
    .filter(item => item.isEnabled !== false)
    .map(item => ({
      ...item,
      children: item.children ? filterEnabledCategories(item.children) : undefined,
    }));
};

export const formatDate = (dateString?: string | null): string => {
  if (!dateString) {
    return '';
  }
  try {
    return formatStoredDate(dateString);
  } catch {
    return String(dateString);
  }
};

/** A figure to the currency's own minor units (12.345 KWD, ¥1,500), two without one (#1139). */
export const formatNumber = (
  num: number | null | undefined,
  locale: string,
  currency?: string | null,
): string => {
  if (num === null || num === undefined) {
    return '—';
  }
  const digits = minorUnitsOf(currency);
  return new Intl.NumberFormat(resolveLocale(locale), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(num);
};

/** `formatNumber` for a page: in the statement's currency, unless a row names its own. */
export const numberFormatter =
  (locale: string, currency?: string | null) =>
  (num?: number | null, own?: string | null): string =>
    formatNumber(num, locale, own ?? currency);

export const formatLabel = (
  template: string | undefined,
  replacements: Record<string, string | number>,
): string => {
  if (!template) {
    return '';
  }
  return Object.entries(replacements).reduce(
    (result, [key, value]) => result.replaceAll(`{${key}}`, String(value)),
    template,
  );
};

// ---------------------------------------------------------------------------
// Reconstructed helpers consumed across the Statement Edit page
// ---------------------------------------------------------------------------

export type MetadataHints = {
  startDate: string;
  endDate: string;
  openingBalance: string;
  closingBalance: string;
};

type BuildHintsParams = {
  prefix?: string;
  locale: string;
  meta?: {
    dateFrom?: string | null;
    dateTo?: string | null;
    balanceStart?: number | null;
    balanceEnd?: number | null;
  };
  fmt: (n?: number | null) => string;
  labels: Record<string, { value: string }>;
};

export function buildHints({ prefix, locale, meta, fmt, labels }: BuildHintsParams): MetadataHints {
  const filePrefix = prefix ?? labels.fromFilePrefix.value;
  const { dateFrom, dateTo, balanceStart, balanceEnd } = meta ?? {};
  const dateHint = (value?: string | null): string =>
    value
      ? `${filePrefix}${(toDate(value) ?? new Date(value)).toLocaleDateString(resolveLocale(locale))}`
      : '';
  return {
    startDate: dateHint(dateFrom),
    endDate: dateHint(dateTo),
    openingBalance:
      balanceStart != null ? `${filePrefix}${fmt(balanceStart)}` : labels.enterOpeningBalance.value,
    closingBalance:
      balanceEnd != null ? `${filePrefix}${fmt(balanceEnd)}` : labels.enterManuallyHint.value,
  };
}

export function ignoreEventArg<T>(handler: (value: T) => void): (event: unknown, value: T) => void {
  return (_event, value) => handler(value);
}

export const countArray = (items?: readonly unknown[] | null): number => items?.length ?? 0;

export const getParsingStats = (pd: {
  errors?: readonly string[] | null;
  warnings?: readonly string[] | null;
  otherBankMentions?: readonly string[] | null;
}): { errCount: number; warnCount: number; mentions: readonly string[] } => ({
  errCount: countArray(pd.errors),
  warnCount: countArray(pd.warnings),
  mentions: pd.otherBankMentions ?? [],
});

export const toOptionalStr = (value?: number | string | null): string | undefined =>
  value == null ? undefined : String(value);

export const toUpperOrUndefined = (value?: string | null): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed.toUpperCase() : undefined;
};

export const sumTransactionCredit = (transactions: Transaction[]): number =>
  transactions.reduce((sum, tx) => {
    const credit = Number(tx.credit);
    return sum + (Number.isNaN(credit) ? 0 : credit);
  }, 0);

export const sumTransactionDebit = (transactions: Transaction[]): number =>
  transactions.reduce((sum, tx) => {
    const debit = Number(tx.debit);
    return sum + (Number.isNaN(debit) ? 0 : debit);
  }, 0);

export const formatSummaryAmount = (
  amount: number,
  formatNumber: (n?: number | null) => string,
): string => (Number.isNaN(amount) ? '0.00' : formatNumber(amount));
