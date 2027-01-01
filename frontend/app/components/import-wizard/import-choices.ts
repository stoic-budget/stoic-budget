/** The dates an import from an account's gap is held to, `YYYY-MM-DD`, both ends included. */
export interface ImportPeriod {
  from: string;
  to: string;
}

/** Where the wizard was opened from: an account, or a statement it could not read. */
export interface ImportFrom {
  /** The account the rows go to; none leaves the server to find it. */
  id?: string;
  currency: string;
  period?: ImportPeriod;
  /** The unreadable statement this import takes the place of. */
  replaces?: string;
  /** The rows that statement holds now. */
  replacesRows?: number;
  /** `id` is an investment account a trades file goes into, creating the holdings it names. */
  investment?: boolean;
}

/** What the person chose for the sheet besides the column roles. */
export interface ImportChoices {
  currency: string;
  categorize: boolean;
  /** Transactions only: the account the rows go to, '' to let the server find it. */
  walletId: string;
  /** Opened from a gap between an account's statements: its dates. */
  period: ImportPeriod | null;
  /** Import only the rows dated in `period`. */
  heldToPeriod: boolean;
  /** Trades only: the investment account holdings are matched in, '' for all of them. */
  investmentAccountId: string;
  /** Trades only: create a holding a row names that the account does not have. */
  createMissingHoldings: boolean;
  /** Transactions only: the unreadable statement the import replaces, '' for none. */
  replacesStatementId: string;
  /** The rows the replaced statement holds. */
  replacesRows: number;
  /** The new row count the person agreed to, when it is below that. */
  confirmedRows: number | null;
}

/** Opened from an account, its rows go there in its currency, held to its gap when one was picked. */
export const initialImportChoices = (
  account: ImportFrom | undefined,
  workspaceCurrency: string,
): ImportChoices => ({
  currency: account?.currency ?? workspaceCurrency,
  categorize: true,
  walletId: account?.investment ? '' : (account?.id ?? ''),
  period: account?.period ?? null,
  heldToPeriod: Boolean(account?.period),
  investmentAccountId: (account?.investment && account.id) || '',
  createMissingHoldings: Boolean(account?.investment),
  replacesStatementId: account?.replaces ?? '',
  replacesRows: account?.replacesRows ?? 0,
  confirmedRows: null,
});
