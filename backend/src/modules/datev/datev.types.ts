import type { MissingRate } from '../../contracts';
import type { DatevChart, DatevConceptKey } from './datev-accounts';
import type { DatevBooking } from './datev-format';
import type { DatevIssue } from './datev-split';

export interface DatevSettings {
  /** The export makes sense here: a business in Germany or Austria. */
  available: boolean;
  chart: DatevChart;
  consultantNumber: number | null;
  clientNumber: number | null;
  bankAccount: string;
  accounts: Record<string, string>;
  /** Statement account number (IBAN) → DATEV account, for a business with several bank accounts. */
  bankAccounts: Record<string, string>;
}

export interface DatevMapping {
  categories: DatevMappingRow[];
  /** The bank accounts the year's statements came from, and the DATEV account each books to. */
  bankAccounts: Array<{ accountNumber: string; transactionCount: number; account: string | null }>;
}

export interface DatevMappingRow {
  categoryId: string;
  name: string;
  type: 'income' | 'expense';
  transactionCount: number;
  account: string | null;
  suggestion: { concept: DatevConceptKey; account: string; name: string } | null;
}

export interface DatevPreview {
  bookings: number;
  skipped: {
    uncategorized: number;
    unmapped: Array<{ categoryId: string; name: string; count: number }>;
    /** Rows in another currency with no exchange rate for their day. */
    foreignCurrency: number;
    /** The currencies of those rows: the file is refused until their rates are in. */
    foreignCurrencies: string[];
    /** Each of them with the first day a rate is missing for. */
    missing: MissingRate[];
  };
  /** Rows in another currency, converted to euros at the rate of their day. */
  converted: number;
  issues: DatevIssue[];
  /** What is missing before a file can be made: the numbers DATEV matches a file to a client by. */
  missingSettings: Array<'consultantNumber' | 'clientNumber'>;
}

export interface Built {
  bookings: DatevBooking[];
  preview: DatevPreview;
}
