import { amountText } from '@/app/components/transactions/helpers/duplicate-draft';
import type { RecentManualEntry } from '@/app/lib/contracts';
import type { ManualExpenseDraft } from '@/app/lib/statement-expense-drawer';

type ChipAccount = { id: string; name: string; currency: string; isActive: boolean };

/** The account an entry was booked to, when the form can still offer it in that currency. */
function usableAccount(entry: RecentManualEntry, accounts: readonly ChipAccount[]) {
  return accounts.find(
    item =>
      item.id === entry.walletId &&
      item.isActive &&
      item.currency.toUpperCase() === entry.currency.toUpperCase(),
  );
}

/**
 * The manual form filled in from a recent entry: payee, amount, category and
 * account. The category stays only while the form still offers it; the date is
 * the form's own, so nothing is saved until Save.
 */
export function recentEntryDraft(
  entry: RecentManualEntry,
  categoryIds: ReadonlySet<string>,
  accounts: readonly ChipAccount[],
): ManualExpenseDraft {
  const currency = entry.currency.toUpperCase();
  return {
    amount: amountText(Number(entry.amount), currency),
    currency,
    merchant: entry.merchant,
    // A hand-entered row stores the merchant as its purpose when none was given.
    description: entry.description === entry.merchant ? '' : entry.description,
    categoryId: entry.categoryId && categoryIds.has(entry.categoryId) ? entry.categoryId : '',
    taxRateId: '',
    walletId: usableAccount(entry, accounts)?.id,
  };
}

/** "ACME Cleaning · 60.00 EUR · Cash": what a chip says. */
export function recentEntryLabel(entry: RecentManualEntry, accounts: readonly ChipAccount[]) {
  const currency = entry.currency.toUpperCase();
  const parts = [
    entry.merchant,
    `${amountText(Number(entry.amount), currency)} ${currency}`,
    usableAccount(entry, accounts)?.name,
  ];
  return parts.filter(Boolean).join(' · ');
}
