import type { DashboardRecentTransaction } from '../../contracts';
import { BankName } from '../../entities/bank-name';
import { isTypedIn } from '../reports/top-leaderboard.util';
import { SMS_DETECTOR } from '../statements/sms-booking';
import { BANK_DISPLAY_NAMES, maskAccountNumber } from './bank-display-names';

type Origin = DashboardRecentTransaction['origin'];

/**
 * What only the row tells about how it got in, for a query aliased `t`: synced from a crypto
 * wallet, or booked from a receipt of the same workspace (a mail, Telegram or upload receipt
 * books a row with no statement). Null otherwise.
 */
export const RECENT_ROW_KIND_SQL = `CASE WHEN t.crypto_wallet_id IS NOT NULL THEN 'crypto'
  WHEN EXISTS (SELECT 1 FROM receipts r WHERE r.transaction_id = t.id
    AND r.workspace_id = t.workspace_id AND r.deleted_at IS NULL) THEN 'receipt' END`;

export interface RecentSourceRow {
  /** The row's own account, else its statement's. */
  walletName: string | null;
  /** Null for a row with no statement. */
  bankName: BankName | null;
  accountNumber: string | null;
  statementId: string | null;
  rowKind: 'crypto' | 'receipt' | null;
  parsingDetails: { detectedBy?: unknown } | null;
}

/** Statements made by a part of the app, by `parsingDetails.detectedBy`. */
const MADE_BY: Record<string, Origin> = {
  [SMS_DETECTOR]: 'sms',
  'receipt-scan': 'receipt',
  'custom-table-conversion': 'table',
};

/** How a row got in: what the card names when no account does. */
function originOf(row: RecentSourceRow): Origin {
  if (row.rowKind) return row.rowKind;
  // Without a statement the row was made in the app: a bill paid in cash, a balance fix, a note.
  if (!row.statementId || isTypedIn(row.parsingDetails)) return 'manual';
  const detectedBy = row.parsingDetails?.detectedBy;
  // Anything else came from a file: a bank's statement, a CSV, an import from another app.
  return (typeof detectedBy === 'string' && MADE_BY[detectedBy]) || 'file';
}

/**
 * What a recent row is shown under: its account's name, else a bank someone knows with the
 * number's last four, else the last four alone. "Other" is not a bank's name, so it is never
 * printed: with nothing to name the account is null and the client names the origin.
 */
export function recentRowSource(
  row: RecentSourceRow,
): Pick<DashboardRecentTransaction, 'account' | 'origin'> {
  const origin = originOf(row);
  if (row.walletName) {
    return { account: row.walletName, origin };
  }
  const masked = maskAccountNumber(row.accountNumber);
  const bank =
    row.bankName && row.bankName !== BankName.OTHER ? BANK_DISPLAY_NAMES[row.bankName] : null;
  const account = bank && masked ? `${bank} ${masked}` : (bank ?? masked);
  return { account, origin };
}
