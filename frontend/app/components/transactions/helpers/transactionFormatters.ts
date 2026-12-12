import { formatMoney } from '@/app/lib/format-money';
import { resolveLocaleTag } from '@/app/lib/user-format';
import { formatStoredDateWithOptions } from '@/app/lib/user-format-store';
import type { Transaction } from '../types';

function resolveLocale(locale: string): string {
  return resolveLocaleTag(locale);
}

export function formatDate(dateString: string, locale: string): string {
  return formatStoredDateWithOptions(
    dateString,
    { year: 'numeric', month: 'short', day: 'numeric' },
    resolveLocale(locale),
  );
}

export function formatAmount(amount: number, currency: string, locale: string): string {
  if (Number.isNaN(amount)) return '—';
  return formatMoney(amount, currency, locale);
}

/** Kept out of spending by a link (own transfer, investment, reimbursement): unlinked before a split. */
export const isLinkedRow = (
  row: Pick<Transaction, 'transferPairId' | 'investmentAccountId' | 'reimbursementOfId'>,
): boolean => Boolean(row.transferPairId || row.investmentAccountId || row.reimbursementOfId);
