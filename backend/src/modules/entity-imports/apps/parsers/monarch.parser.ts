import { parseAppAmount, readDateColumn } from '../app-amounts';
import { cellOf, type DetectedFormat } from '../app-formats';
import { type AppProblem, type AppTxn, appTxn } from '../app-model';

/**
 * Monarch Money's "Download transactions" file, as several open-source readers
 * describe it (Monarch's own help page refuses automated access, so confirm
 * against a real export before relying on it): one CSV for every account with
 * `Date, Merchant, Category, Account, Original Statement, Notes, Amount, Tags`,
 * ISO dates and signed amounts (below zero is money out). A transfer is two rows
 * in two accounts under the category `Transfer`; the file does not name the
 * other account, so the two legs are found by day and size. The file has no
 * balances and no currency.
 */
/** Monarch files a card payment under its transfers too: money out of one account, in to another. */
const TRANSFERS = new Set(['transfer', 'credit card payment']);
const UNCATEGORIZED = 'uncategorized';

export function parseMonarch(
  fileName: string,
  format: DetectedFormat,
  rows: string[][],
): { txns: AppTxn[]; problems: AppProblem[] } {
  const { columns } = format;
  const cell = (row: string[], name: string) => cellOf(row, columns, name);
  const dates = readDateColumn(rows.map(row => cell(row, 'date')));
  const txns: AppTxn[] = [];
  const problems: AppProblem[] = [];
  const transfers: AppTxn[] = [];

  rows.forEach((row, index) => {
    const line = index + 2;
    const account = cell(row, 'account');
    const date = dates[index];
    const amount = parseAppAmount(cell(row, 'amount'), '.');
    if (!account) {
      problems.push({ fileName, row: line, reason: 'account' });
      return;
    }
    if (!date) {
      problems.push({ fileName, row: line, reason: 'date' });
      return;
    }
    if (!amount) {
      problems.push({ fileName, row: line, reason: 'amount' });
      return;
    }
    const category = cell(row, 'category');
    const isTransfer = TRANSFERS.has(category.toLowerCase());
    const merchant = cell(row, 'merchant');
    const original = cell(row, 'original statement');
    const txn = appTxn({
      fileName,
      row: line,
      account,
      date,
      amount,
      payee: merchant || original,
      // What the person wrote, then what the bank printed when that says more than the merchant.
      memo: [cell(row, 'notes'), original && original !== merchant ? original : '']
        .filter(Boolean)
        .join(' · '),
      category: isTransfer || category.toLowerCase() === UNCATEGORIZED ? null : category || null,
    });
    txns.push(txn);
    if (isTransfer) {
      transfers.push(txn);
    }
  });
  pairTransfers(transfers);
  return { txns, problems };
}

/**
 * Each money-out transfer row with a money-in row of the same day and size in
 * another account becomes the two legs of one transfer. A row left without a
 * partner stays an ordinary uncategorised row.
 */
function pairTransfers(transfers: AppTxn[]): void {
  const waiting = new Map<string, AppTxn[]>();
  for (const txn of transfers) {
    const own = `${txn.date}|${Math.abs(txn.amount)}`;
    const partner = (waiting.get(own) ?? []).find(
      other => other.amount < 0 !== txn.amount < 0 && other.account !== txn.account,
    );
    if (partner) {
      waiting.set(
        own,
        (waiting.get(own) ?? []).filter(other => other !== partner),
      );
      partner.transferTo = txn.account;
      txn.transferTo = partner.account;
    } else {
      waiting.set(own, [...(waiting.get(own) ?? []), txn]);
    }
  }
}
