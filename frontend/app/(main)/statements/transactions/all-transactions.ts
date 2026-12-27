import type {
  PayPeriodContext,
  TransactionListPage,
  TransactionsOverview,
} from '@/app/lib/contracts';
import { periodBounds, periodOf } from '@/app/lib/contracts/workspaces/pay-period';

export type ListedRow = TransactionListPage['data'][number];
export type OverviewSlice = TransactionsOverview['categories'][number];
export type Direction = 'expense' | 'income' | 'transfer';

/** Slice keys the backend leaves for the page to name. */
export const UNCATEGORIZED_SLICE = '__uncategorized__';
export const NO_ACCOUNT_SLICE = '__no_account__';
export const OTHER_SLICE = '__other__';

/** Past this many slices a pie rolls the smallest up into one "Other". */
const MAX_SLICES = 9;

/** The period the page shows: one month (`YYYY-MM`) or everything. */
export type Period = { kind: 'month'; month: string } | { kind: 'all' };
/**
 * The transactions list can also show one day (`YYYY-MM-DD`): what a search
 * hit opens, so its row is on the first page.
 */
export type ListPeriod = Period | { kind: 'day'; day: string };

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * `?month=` when valid, else this month: the workspace month today falls in once its
 * pay period is known (with months from the 10th, 5 January is still December), the
 * same month the backend lists the cards up to. `?all=1` shows everything.
 */
export function periodFromParams(
  params: { get(name: string): string | null },
  payPeriod?: PayPeriodContext,
  now: Date = new Date(),
): Period {
  if (params.get('all') === '1') {
    return { kind: 'all' };
  }
  const month = params.get('month');
  if (month && MONTH.test(month)) {
    return { kind: 'month', month };
  }
  const today = `${monthOf(now)}-${String(now.getDate()).padStart(2, '0')}`;
  return { kind: 'month', month: payPeriod ? periodOf(payPeriod, today) : monthOf(now) };
}

export function monthOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** First and last day (`YYYY-MM-DD`) of a `YYYY-MM` month: the workspace's own with a pay period. */
export function monthBounds(
  month: string,
  payPeriod?: PayPeriodContext,
): { from: string; to: string } {
  if (payPeriod) {
    return periodBounds(payPeriod, month);
  }
  const [year, index] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, index, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` };
}

/** The transactions list's period: `?day=` when valid (and not `?all=1`), else as `periodFromParams`. */
export function listPeriodFromParams(
  params: { get(name: string): string | null },
  payPeriod?: PayPeriodContext,
  now: Date = new Date(),
): ListPeriod {
  const day = params.get('day');
  return day && DAY.test(day) && params.get('all') !== '1'
    ? { kind: 'day', day }
    : periodFromParams(params, payPeriod, now);
}

/** The first and last day the list asks for; none for everything. */
export function periodRange(
  period: ListPeriod,
  payPeriod?: PayPeriodContext,
): { from?: string; to?: string } {
  if (period.kind === 'day') {
    return { from: period.day, to: period.day };
  }
  return period.kind === 'month' ? monthBounds(period.month, payPeriod) : {};
}

/** Where a row's "Open document" goes: none without a statement, or with only a generated one. */
export function documentHrefOf(
  row: Pick<ListedRow, 'statementId' | 'generatedDocument'>,
): string | null {
  return row.statementId && !row.generatedDocument ? `/statements/${row.statementId}/edit` : null;
}

/** A transfer between own accounts reads as one; a reimbursement stays income. */
export function directionOf(row: ListedRow): Direction {
  if (row.transferPairId && (row.transferPairKind ?? 'transfer') === 'transfer') {
    return 'transfer';
  }
  return row.transactionType;
}

/** The signed amount: income up, spending down. */
export function signedAmount(row: ListedRow): number {
  const debit = Number(row.debit ?? 0);
  const credit = Number(row.credit ?? 0);
  if (debit || credit) {
    return credit - debit;
  }
  const amount = Math.abs(Number(row.amount ?? 0));
  return row.transactionType === 'income' ? amount : -amount;
}

/**
 * Where the money came from and went: an expense leaves its wallet for the
 * counterparty, income arrives from the counterparty, and a transfer's other
 * side is the other leg's wallet. Null when nothing names that side.
 */
export function rowSides(row: ListedRow): { source: string | null; destination: string | null } {
  const own = row.wallet?.name?.trim() || null;
  const other =
    (row.transferPairId ? row.transferPairWallet?.name?.trim() : null) ||
    // A crypto row's counterparty is a shortened address; the name given to it reads better.
    (row.cryptoWalletId ? row.payee?.name?.trim() : null) ||
    row.counterpartyName?.trim() ||
    null;
  return row.transactionType === 'expense'
    ? { source: own, destination: other }
    : { source: other, destination: own };
}

/** The largest slices as they are, the rest summed into one marked `isOther`. */
export function rollUpSlices(
  slices: readonly OverviewSlice[],
): Array<OverviewSlice & { isOther?: boolean }> {
  if (slices.length <= MAX_SLICES) {
    return [...slices];
  }
  const kept = slices.slice(0, MAX_SLICES - 1);
  const rest = slices.slice(MAX_SLICES - 1).reduce((sum, slice) => sum + slice.value, 0);
  return [...kept, { key: OTHER_SLICE, name: '', value: rest, isOther: true }];
}

/** The payment types the page offers; the backend knows more, the sample statement showed these. */
export const FILTER_PAYMENT_TYPES = ['card', 'bank_transfer_in'] as const;
export type FilterPaymentType = (typeof FILTER_PAYMENT_TYPES)[number];

/** `?paymentType=` when it is one the page offers, else no filter. */
export function paymentTypeFromParams(params: {
  get(name: string): string | null;
}): FilterPaymentType | undefined {
  const value = params.get('paymentType');
  return FILTER_PAYMENT_TYPES.find(type => type === value);
}
