import { amountScaleOf, FALLBACK_CURRENCY } from '@/app/lib/currency';
import { formatMoney as formatCurrency } from '@/app/lib/format-money';
import type {
  Payable,
  PayableDirection,
  PayableSource,
  PayableStatus,
  PayablesSummary,
} from '@/app/lib/payables-api';
import { resolveLocaleTag } from '@/app/lib/user-format';
import { formatStoredDate } from '@/app/lib/user-format-store';

export type PayablesSortOption = 'dueDateAsc' | 'dueDateDesc' | 'amountDesc' | 'vendorAsc';

export interface PayablesFiltersState {
  search: string;
  status: PayableStatus | 'all';
  source: PayableSource | 'all';
  dueDateFrom: string;
  dueDateTo: string;
  /** A tag id, or '' for every bill. */
  tagId: string;
  sort: PayablesSortOption;
}

export const DEFAULT_PAYABLES_FILTERS: PayablesFiltersState = {
  search: '',
  status: 'all',
  source: 'all',
  dueDateFrom: '',
  dueDateTo: '',
  tagId: '',
  sort: 'dueDateAsc',
};

export const resolveLocale = (locale?: string): string => {
  return resolveLocaleTag(locale);
};

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const parsePayableDate = (value?: string | null): Date | null => {
  if (!value) {
    return null;
  }

  if (DATE_ONLY_PATTERN.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    const parsed = new Date(year, month - 1, day);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

export const toNumber = (value: number | string | null | undefined): number => {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  const parsed = typeof value === 'string' ? Number(value) : value;
  return Number.isFinite(parsed) ? parsed : 0;
};

export const formatMoney = (
  value: number | string | null | undefined,
  currency = FALLBACK_CURRENCY,
  locale = 'en',
): string => formatCurrency(toNumber(value), currency, locale);

export const formatPayableDate = (value?: string | null, locale = 'en'): string => {
  const date = parsePayableDate(value);
  if (!date) {
    return '—';
  }
  return formatStoredDate(date, resolveLocale(locale));
};

/** A figure in the digits of its bill's currency: three for dinars, else two. */
export const toBillScale = (value: number, currency?: string): number => {
  const scale = 10 ** amountScaleOf(currency);
  return Math.round(value * scale) / scale;
};

/** Below half the smallest unit two amounts of a bill are the same. */
export const halfUnitOf = (currency?: string): number => 0.5 / 10 ** amountScaleOf(currency);

/** What is still owed on a bill: its amount less the payments recorded against it. */
export const outstandingOf = (
  payable: Pick<Payable, 'amount' | 'paidAmount'> & { currency?: string },
): number => toBillScale(toNumber(payable.amount) - toNumber(payable.paidAmount), payable.currency);

/**
 * What a bill brought in. A paid bill counts its payments, or its amount when
 * marked paid without them: a credit note lowers the amount after the money
 * came in, and the money stays what it was (#1749). An open bill counts its
 * payments, up to its amount.
 */
export const receivedOf = (payable: Pick<Payable, 'status' | 'amount' | 'paidAmount'>): number => {
  const amount = toNumber(payable.amount);
  const paid = toNumber(payable.paidAmount);
  return payable.status === 'paid' ? Math.max(amount, paid) : Math.min(paid, amount);
};

/** The amount a bill's row shows: what came in once it is paid, its amount until then. */
export const rowAmountOf = (payable: Pick<Payable, 'status' | 'amount' | 'paidAmount'>): number =>
  payable.status === 'paid' ? receivedOf(payable) : toNumber(payable.amount);

export const isPayableOverdue = (payable: Pick<Payable, 'status' | 'dueDate'>): boolean => {
  if (!payable.dueDate) {
    return false;
  }
  if (payable.status === 'paid' || payable.status === 'archived') {
    return false;
  }

  const dueDate = parsePayableDate(payable.dueDate);
  if (!dueDate) {
    return false;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  dueDate.setHours(0, 0, 0, 0);
  return dueDate < today;
};

type PayablesListParams = {
  direction?: PayableDirection;
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  source?: string;
  dueDateFrom?: string;
  dueDateTo?: string;
  tagId?: string;
  sort: PayablesSortOption;
};

const resolveOptional = (value: string, empty: string): string | undefined =>
  value === empty ? undefined : value || undefined;

export const buildPayablesListParams = (
  filters: PayablesFiltersState,
  pagination?: { page?: number; limit?: number; direction?: PayableDirection },
): PayablesListParams => ({
  direction: pagination?.direction,
  page: pagination?.page,
  limit: pagination?.limit,
  search: filters.search || undefined,
  status: resolveOptional(filters.status, 'all'),
  source: resolveOptional(filters.source, 'all'),
  dueDateFrom: filters.dueDateFrom || undefined,
  dueDateTo: filters.dueDateTo || undefined,
  tagId: filters.tagId || undefined,
  sort: filters.sort,
});

/** `value` is null while a currency without a rate is part of the figure. */
type SummaryCardItem = { key: string; value: number | null; count: number };

/**
 * The four cards. The first is everything still open, overdue included: an
 * overdue bill is still waiting to be paid, so leaving it out read as "nothing
 * to pay" next to a card full of overdue ones. Overdue is then a part of it.
 */
export const getSummaryCardItems = (summary: PayablesSummary): readonly SummaryCardItem[] =>
  [
    {
      key: 'toPay',
      value:
        summary.toPay === null || summary.overdue === null ? null : summary.toPay + summary.overdue,
      count: summary.toPayCount + summary.overdueCount,
    },
    { key: 'overdue', value: summary.overdue, count: summary.overdueCount },
    { key: 'dueThisWeek', value: summary.dueThisWeek, count: summary.dueThisWeekCount ?? 0 },
    { key: 'paidTotal', value: summary.paidTotal, count: summary.paidTotalCount },
  ] as readonly SummaryCardItem[];

/** Whole days a due date is behind today, by the calendar. */
export function daysOverdue(dueDate: string | null | undefined): number {
  const due = parsePayableDate(dueDate);
  if (!due) {
    return 0;
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  due.setHours(0, 0, 0, 0);
  return Math.round((today.getTime() - due.getTime()) / 86_400_000);
}

export type StatusTone = 'overdue' | 'done' | 'partial' | 'neutral';

export function toneOf(payable: Payable, overdue: boolean): StatusTone {
  if (overdue) {
    return 'overdue';
  }
  if (payable.status === 'paid') {
    return 'done';
  }
  return payable.status === 'partially_paid' ? 'partial' : 'neutral';
}

/**
 * How a row reads: overdue past its due date, whatever was stored. A bill stored as overdue whose
 * day has not come (its date moved later, or it has none) reads as open again, part paid if money
 * came in, as the Status filter files it (#1753).
 */
export function statusOf(payable: Payable): { overdue: boolean; tone: StatusTone; key: string } {
  const overdue = isPayableOverdue(payable);
  const reopened = toNumber(payable.paidAmount) > 0 ? 'partially_paid' : 'to_pay';
  const status = payable.status === 'overdue' ? reopened : payable.status;
  const key = overdue ? 'overdue' : payable.skippedAt ? 'skipped' : status;
  return { overdue, key, tone: toneOf({ ...payable, status }, overdue) };
}

const PAYABLE_STATUSES = ['to_pay', 'scheduled', 'partially_paid', 'paid', 'overdue', 'archived'];
const PAYABLE_SOURCES = ['manual', 'invoice', 'statement'];

/** Status and source a link can preselect; anything else in the address is ignored. */
export const filtersFromSearchParams = (
  searchParams: Pick<URLSearchParams, 'get'> | null,
): PayablesFiltersState => {
  const status = searchParams?.get('status');
  const source = searchParams?.get('source');
  return {
    ...DEFAULT_PAYABLES_FILTERS,
    status:
      status && PAYABLE_STATUSES.includes(status)
        ? (status as PayablesFiltersState['status'])
        : DEFAULT_PAYABLES_FILTERS.status,
    source:
      source && PAYABLE_SOURCES.includes(source)
        ? (source as PayablesFiltersState['source'])
        : DEFAULT_PAYABLES_FILTERS.source,
  };
};

/** Fills `{name}` slots in a translated template. */
export const fillTemplate = (template: string, values: Record<string, string | number>): string =>
  Object.entries(values).reduce(
    (result, [key, value]) => result.replace(`{${key}}`, String(value)),
    template,
  );

/** The rows a page shows, counted from one: "21–40 of 57"; none of an empty list. */
export function pageRange(pagination: { page: number; pageSize: number; totalItems: number }) {
  const { page, pageSize, totalItems } = pagination;
  const to = Math.min(page * pageSize, totalItems);
  const from = totalItems === 0 ? 0 : Math.min((page - 1) * pageSize + 1, to);
  return { from, to };
}
