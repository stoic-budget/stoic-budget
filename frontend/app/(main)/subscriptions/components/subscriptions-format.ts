import { formatStoredDateWithOptions, formatWholeNumber } from '@/app/lib/user-format-store';

/** "12 USD": whole units, as the subscriptions page shows money. */
export const formatAmount = (amount: number, currency: string) =>
  `${formatWholeNumber(amount)} ${currency}`;

/** "Dec 26" for a month's column. */
export const formatMonthLabel = (month: string) =>
  formatStoredDateWithOptions(`${month}-01`, { month: 'short', year: '2-digit' });

/** "13 Dec", or a dash for no date. */
export const formatDate = (date: string | null) =>
  date ? formatStoredDateWithOptions(date, { day: 'numeric', month: 'short' }) : '—';
