import type { TransactionType } from '../../../entities/transaction.entity';

export interface TopCategoriesReport {
  /** The workspace's currency every amount is in, at each row's own day's rate. */
  currency: string;
  /** Currencies with no rate to it: their rows are left out, not counted one to one. */
  missingRates: string[];
  period: {
    from: string;
    to: string;
  };
  totals: {
    income: number | null;
    expense: number | null;
    net: number | null;
    transactions: number;
  };
  categories: Array<{
    id: string | null;
    name: string;
    amount: number | null;
    percentage: number | null;
    transactions: number;
    type: TransactionType;
    color?: string | null;
    icon?: string | null;
  }>;
  banks: Array<{
    bankName: string;
    amount: number | null;
    percentage: number | null;
    statements: number;
  }>;
  counterparties: Array<{
    name: string;
    amount: number | null;
    percentage: number | null;
    transactions: number;
    type: TransactionType;
  }>;
}
