import { Equal, In, IsNull, Or, type Repository } from 'typeorm';
import type { DashboardRecentTransaction } from '../../contracts';
import { BankName } from '../../entities/bank-name';
import type { Receipt } from '../../entities/receipt.entity';
import { Transaction } from '../../entities/transaction.entity';
import { isTypedIn } from '../reports/top-leaderboard.util';
import { SMS_DETECTOR } from '../statements/sms-booking';
import { BANK_DISPLAY_NAMES, maskAccountNumber } from './bank-display-names';
import type { RecentRowLink } from './bill-hrefs';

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
  /** Shared by the parts of a split row. */
  splitGroupId: string | null;
  parsingDetails: { detectedBy?: unknown; bankSync?: unknown } | null;
}

/** A row of the recent-transactions query: its category, what names its source and what links it. */
export type RecentListedRow = RecentSourceRow &
  RecentRowLink & {
    categoryId: string | null;
    categoryName: string | null;
    categoryColor: string | null;
    categoryIcon: string | null;
  };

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
  if (row.parsingDetails?.bankSync === true) return 'sync';
  const detectedBy = row.parsingDetails?.detectedBy;
  // Anything else came from a file: a bank's statement, a CSV, an import from another app.
  return (typeof detectedBy === 'string' && MADE_BY[detectedBy]) || 'file';
}

/**
 * What a recent row is shown under: its account's name, else a bank someone knows with the
 * number's last four, else the last four alone. "Other" is not a bank's name, so it is never
 * printed: with nothing to name the account is null and the client names the origin. A scan's
 * bank is only a guess from the vendor's name, and a feed's number is the provider's own id for
 * the account: neither is shown.
 */
export function recentRowSource(row: RecentSourceRow, bookedByReceipt = false): Source {
  const origin = originOf(row, bookedByReceipt);
  if (row.walletName) {
    return { account: row.walletName, origin };
  }
  if (origin === 'sync') {
    return { account: null, origin };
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
 * (`createdTransaction` false). Null is a receipt approved before that was kept: counted. A part
 * split off a booked row is booked too: the receipt points at one part of the group only. Two
 * single-table questions, each on a workspace index: the groups' parts, then their receipts.
 */
export async function recentRowSources(
  receipts: Repository<Receipt>,
  workspaceId: string,
  rows: Array<RecentSourceRow & { id: string }>,
): Promise<(row: RecentSourceRow & { id: string }) => Source> {
  const own = rows.filter(row => !row.statementId);
  const groups = [...new Set(own.map(row => row.splitGroupId).filter(id => !!id))];
  const parts = groups.length
    ? await receipts.manager.getRepository(Transaction).find({
        select: { id: true, splitGroupId: true },
        where: { workspaceId, statementId: IsNull(), splitGroupId: In(groups) },
      })
    : [];
  const ids = [...new Set([...own.map(row => row.id), ...parts.map(part => part.id)])];
  const booked = ids.length
    ? await receipts.find({
        select: { id: true, transactionId: true },
        where: {
          workspaceId,
          transactionId: In(ids),
          deletedAt: IsNull(),
          createdTransaction: Or(IsNull(), Equal(true)),
        },
      })
    : [];
  const bookedIds = new Set(booked.map(receipt => receipt.transactionId));
  const bookedGroups = new Set(
    parts.filter(part => bookedIds.has(part.id)).map(part => part.splitGroupId),
  );
  return row => {
    const byGroup = !row.statementId && !!row.splitGroupId && bookedGroups.has(row.splitGroupId);
    return recentRowSource(row, bookedIds.has(row.id) || byGroup);
  };
}
