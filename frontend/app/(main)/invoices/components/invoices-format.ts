import type { BadgeVariant } from '@/app/components/ui/badge';
import type { InvoiceStatus } from '@/app/lib/invoices-api';
import { toDate } from '@/app/lib/user-format';
import { formatStoredDateWithOptions } from '@/app/lib/user-format-store';

export function formatInvoiceDate(value: string | null | undefined, locale = 'en'): string {
  if (!value) {
    return '—';
  }
  // An issue or due date is a calendar day: read and shown where the person is.
  const date = toDate(value);
  if (!date) {
    return '—';
  }
  // The date order chosen in settings wins; on "auto" the language's own short date (#1393).
  return formatStoredDateWithOptions(
    date,
    { year: 'numeric', month: 'short', day: 'numeric' },
    locale,
  );
}

/**
 * A tax rate as a picker lists it: "Reduced (7%)", but "USt 19%" or "Tax exempt (0%)" as named,
 * since their names already say the rate (#1396).
 */
export function taxRateLabel(rate: { name: string; rate: number }): string {
  const percent = String(Number(rate.rate)).replace('.', '[.,]');
  const named = new RegExp(`(^|[^\\d.,])${percent}\\s?%`).test(rate.name);
  return named ? rate.name : `${rate.name} (${rate.rate}%)`;
}

export function getInvoiceStatusVariant(status: InvoiceStatus): BadgeVariant {
  switch (status) {
    case 'paid':
      return 'success';
    case 'partially_paid':
      return 'warning';
    case 'overdue':
      return 'destructive';
    case 'void':
      return 'outline';
    case 'sent':
      return 'info';
    default:
      return 'secondary';
  }
}
