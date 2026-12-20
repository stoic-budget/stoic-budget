/**
 * Shared domain types used across the Top Analysis Views
 * (TopMerchantsView, TopSpendersView, TopCategoriesView).
 */

import type { StatementParsingDetails } from '@/app/lib/contracts';

export type StatementMeta = {
  id: string;
  fileName: string;
  status?: string;
  createdAt?: string | null;
  statementDateFrom?: string | null;
  statementDateTo?: string | null;
  bankName?: string | null;
  fileType?: string | null;
  currency?: string | null;
  exported?: boolean | null;
  paid?: boolean | null;
  workspaceId?: string;
  workspaceName?: string;
  parsingDetails?: StatementParsingDetails | null;
  user?: {
    id: string;
    name?: string | null;
    email?: string | null;
    avatarUrl?: string | null;
  } | null;
};

export type Transaction = {
  id: string;
  statementId?: string | null;
  /** Set when the row came from a synced crypto wallet instead of a statement. */
  cryptoWalletId?: string | null;
  counterpartyName?: string | null;
  transactionDate?: string | null;
  debit?: number | string | null;
  credit?: number | string | null;
  amount?: number | string | null;
  currency?: string | null;
  paymentPurpose?: string | null;
  transactionType?: 'income' | 'expense' | null;
  /** Confirmed by a person in Review; only confirmed rows count in any number. */
  isVerified?: boolean;
  /** The bank still holds it (a card authorisation): no money moved yet, approved or not. */
  isPending?: boolean;
  /** A copy of another row (a scan matched to its bank row, an overlapping import): counted nowhere. */
  isDuplicate?: boolean;
  /** On interest split off a loan payment: that payment. It counts only while the payment does. */
  loanInterestOfId?: string | null;
  /** Money paid back for this expense: spending taken off it, counted only while it counts. */
  reimbursementOfId?: string | null;
  /** One leg of a transfer between own accounts (or a reimbursement): no income or spending. */
  transferPairId?: string | null;
  /** Left out of budgets and every income or spending figure (a one-off such as a car). */
  excludedFromBudgets?: boolean;
  /** A crypto row the person counts as income or spending; any other crypto row is not a flow. */
  countsAsFlow?: boolean;
  createdAt?: string | null;
  workspaceId?: string;
  workspaceName?: string;
  /** Present in category-aware views */
  categoryId?: string | null;
  category?: {
    id?: string | null;
    name?: string | null;
    color?: string | null;
    icon?: string | null;
    type?: string | null;
  } | null;
};

export type ReceiptDocument = {
  id: string;
  subject: string;
  sender: string;
  receivedAt: string;
  status: string;
  /** 'upload' | 'telegram' | 'scan' | 'imap' | 'peppol' — where the receipt originated. */
  source?: string;
  /** Present in category-aware views */
  transactionId?: string | null;
  parsedData?: {
    amount?: number;
    currency?: string;
    vendor?: string;
    date?: string;
    /** Present in category-aware views */
    category?: string;
    categoryId?: string;
    transactionType?: 'income' | 'expense' | 'transfer' | 'unknown';
  } | null;
  workspaceId?: string;
  workspaceName?: string;
  /** The receipt's own tags, as the receipts list returns them. */
  tags?: Array<{ id: string; name: string; color: string | null }>;
};
