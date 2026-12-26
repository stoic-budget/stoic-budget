import { Equal, In, IsNull, Or, type Repository } from 'typeorm';
import type { DashboardRecentTransaction } from '../../contracts';
import { BankName } from '../../entities/bank-name';
import type { Receipt } from '../../entities/receipt.entity';
import { isTypedIn } from '../reports/top-leaderboard.util';
import { SMS_DETECTOR } from '../statements/sms-booking';
import { BANK_DISPLAY_NAMES, maskAccountNumber } from './bank-display-names';

type Origin = DashboardRecentTransaction['origin'];
type Source = Pick<DashboardRecentTransaction, 'account' | 'origin'>;

/** What the row itself tells, for a query aliased `t`: synced from a crypto wallet, or a transfer's fee. */
export const RECENT_ROW_KIND_SQL = `CASE WHEN t.crypto_wallet_id IS NOT NULL THEN 'crypto'
  WHEN t.transfer_fee_of_id IS NOT NULL THEN 'fee' END`;

export interface RecentSourceRow {
  /** The row's own account, else its statement's. */
  walletName: string | null;
  /** Null for a row with no statement. */
  bankName: BankName | null;
  accountNumber: string | null;
  statementId: string | null;
  rowKind: 'crypto' | 'fee' | null;
  parsingDetails: { detectedBy?: unknown } | null;
}

const RECEIPT_SCAN = 'receipt-scan';

/** Statements made by a part of the app, by `parsingDetails.detectedBy`. */
const MADE_BY: Record<string, Origin> = {
  [SMS_DETECTOR]: 'sms',
  [RECEIPT_SCAN]: 'receipt',
  'custom-table-conversion': 'table',
};

/** How a row got in: what the card names when no account does. */
function originOf(row: RecentSourceRow, bookedByReceipt: boolean): Origin {
  if (row.rowKind) return row.rowKind;
  if (bookedByReceipt) return 'receipt';
  // Without a statement the row was made in the app: a bill paid in cash, a balance fix, a note.
  if (!row.statementId || isTypedIn(row.parsingDetails)) return 'manual';
  const detectedBy = row.parsingDetails?.detectedBy;
  // Anything else came from a file: a bank's statement, a CSV, an import from another app.
  return (typeof detectedBy === 'string' && MADE_BY[detectedBy]) || 'file';
}

/**
 * What a recent row is shown under: its account's name, else a bank someone knows with the
 * number's last four, else the last four alone. "Other" is not a bank's name, so it is never
 * printed: with nothing to name the account is null and the client names the origin. A scan's
 * bank is only a guess from the vendor's name, so a scan names none.
 */
export function recentRowSource(row: RecentSourceRow, bookedByReceipt = false): Source {
  const origin = originOf(row, bookedByReceipt);
  if (row.walletName) {
    return { account: row.walletName, origin };
  }
  const masked = maskAccountNumber(row.accountNumber);
  const named =
    row.bankName &&
    row.bankName !== BankName.OTHER &&
    row.parsingDetails?.detectedBy !== RECEIPT_SCAN;
  const bank = named ? BANK_DISPLAY_NAMES[row.bankName as BankName] : null;
  const account = bank && masked ? `${bank} ${masked}` : (bank ?? masked);
  return { account, origin };
}

/**
 * Each row's source. A receipt counts only when it booked the row, which then has no statement:
 * live, of this workspace, and not one attached to a row that already existed
 * (`createdTransaction` false). Null is a receipt approved before that was kept: counted.
 */
export async function recentRowSources(
  receipts: Repository<Receipt>,
  workspaceId: string,
  rows: Array<RecentSourceRow & { id: string }>,
): Promise<(row: RecentSourceRow & { id: string }) => Source> {
  const ids = rows.filter(row => !row.statementId).map(row => row.id);
  const booked = ids.length
    ? await receipts.find({
        select: { transactionId: true },
        where: {
          workspaceId,
          transactionId: In(ids),
          deletedAt: IsNull(),
          createdTransaction: Or(IsNull(), Equal(true)),
        },
      })
    : [];
  const bookedIds = new Set(booked.map(receipt => receipt.transactionId));
  return row => recentRowSource(row, bookedIds.has(row.id));
}
