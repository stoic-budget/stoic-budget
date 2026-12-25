import type { JournalEntrySource } from '../../entities';
import type { BaseLine, SkipReason } from './ledger-posting.rules';

export type PostingOutcome =
  | { status: 'posted' | 'reposted' | 'unchanged'; entryId: string }
  | { status: 'reversed'; entryId: string }
  | { status: 'skipped'; reason: NotBooked | 'not_found' };

/**
 * Why a source is not booked. Beyond the rules' own reasons: a statement in
 * the trash hides its transactions everywhere else in the app (lists and
 * reports filter them out), so the ledger leaves them out too until the
 * statement is restored; and a statement held as possibly misread counts
 * nowhere until its discrepancy is confirmed.
 */
export type NotBooked =
  | SkipReason
  | 'statement_deleted'
  | 'statement_held'
  | 'no_balance_start'
  | 'wallet_backed_by_statement';

/**
 * One opening balance's result. `failed` (a missing rate, usually) leaves that
 * source as it was booked and does not stop the others.
 */
export interface OpeningResult {
  cashAccountId: string | null;
  outcome: PostingOutcome | { status: 'failed'; error: string };
}

export interface EntryDraft {
  workspaceId: string;
  entryDate: string;
  baseCurrency: string;
  memo: string | null;
  source: JournalEntrySource;
  sourceTransactionId?: string | null;
  reversalOfId?: string | null;
  lines: BaseLine[];
  userId?: string | null;
}

export type EntryPlan = Pick<EntryDraft, 'entryDate' | 'baseCurrency' | 'memo' | 'lines'>;

export interface InvoicePostingLine {
  /** Net amount, before tax, major units. */
  amount: number;
  /** Tax on this line, major units; 0 when untaxed. */
  taxAmount: number;
  /** Income category the line's revenue books to; falls back to Sales revenue. */
  categoryId?: string | null;
}

export interface PostInvoiceParams {
  workspaceId: string;
  entryDate: string;
  currency: string;
  lines: InvoicePostingLine[];
  memo?: string | null;
  userId?: string | null;
}
