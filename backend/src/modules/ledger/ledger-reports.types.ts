import type { LedgerAccountType } from '../../entities';

/** Whether the ledger had caught up with its sources when the report was built. */
export interface ReportFreshness {
  upToDate: boolean;
  pendingTransactions: number;
  failingTransactions: number;
  /** Currencies without a rate that something could not be booked for. */
  missingRates?: string[];
}

export interface AccountRow {
  id: string;
  parent_id: string | null;
  code: string;
  name: string;
  account_type: LedgerAccountType;
  is_postable: boolean;
  position: number;
}

export interface AccountNode<T> {
  accountId: string;
  parentId: string | null;
  code: string;
  name: string;
  accountType: LedgerAccountType;
  isPostable: boolean;
  /** Headers carry the sum of their descendants. */
  values: T;
}

export interface TrialBalanceRow {
  accountId: string;
  parentId: string | null;
  code: string;
  name: string;
  accountType: LedgerAccountType;
  isPostable: boolean;
  openingDebit: string;
  openingCredit: string;
  debit: string;
  credit: string;
  closingDebit: string;
  closingCredit: string;
}

export interface TrialBalance {
  baseCurrency: string;
  dateFrom: string;
  dateTo: string;
  freshness: ReportFreshness;
  rows: TrialBalanceRow[];
  /** Over postable accounts only, so headers are not counted twice. */
  totals: Omit<
    TrialBalanceRow,
    'accountId' | 'parentId' | 'code' | 'name' | 'accountType' | 'isPostable'
  >;
  balanced: boolean;
}

export interface AmountRow {
  accountId: string;
  parentId: string | null;
  code: string;
  name: string;
  accountType: LedgerAccountType;
  isPostable: boolean;
  amount: string;
}

export interface ProfitAndLoss {
  baseCurrency: string;
  dateFrom: string;
  dateTo: string;
  freshness: ReportFreshness;
  income: AmountRow[];
  expenses: AmountRow[];
  totals: { income: string; expenses: string; netIncome: string };
}

export interface BalanceSheet {
  baseCurrency: string;
  date: string;
  freshness: ReportFreshness;
  assets: AmountRow[];
  liabilities: AmountRow[];
  equity: AmountRow[];
  /**
   * Income less expenses to date. There is no period close, so profit is not
   * moved into retained earnings; it is shown as its own equity line instead.
   */
  unclosedEarnings: string;
  totals: { assets: string; liabilities: string; equity: string; liabilitiesAndEquity: string };
  balanced: boolean;
}

export interface AccountLedgerLine {
  entryId: string;
  lineNo: number;
  entryNo: string | null;
  entryDate: string;
  memo: string | null;
  source: string;
  side: 'debit' | 'credit';
  amount: string;
  currency: string;
  baseAmount: string;
  /** Base-currency balance after this line, in the account's normal direction. */
  runningBalance: string;
}

export interface AccountLedger {
  baseCurrency: string;
  account: {
    id: string;
    code: string;
    name: string;
    accountType: LedgerAccountType;
    normalBalance: string;
  };
  dateFrom: string;
  dateTo: string;
  freshness: ReportFreshness;
  openingBalance: string;
  closingBalance: string;
  lines: AccountLedgerLine[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ReportOptions {
  /** Build the report even while transactions are still waiting to be booked. */
  allowStale?: boolean;
}
