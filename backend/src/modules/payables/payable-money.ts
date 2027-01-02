import { toDay } from '../../common/recurrence/date-only';
import { minorPerMajor, roundToScale } from '../../common/utils/money.util';
import { amountScaleOf } from '../../contracts/common/currency-minor-units';
import { type Payable, PayableStatus } from '../../entities/payable.entity';

/** Half a minor unit of the currency: the rounding slack money comparisons allow (0.005 for cents). */
export const halfUnit = (currency?: string | null): number => 0.5 / minorPerMajor(currency);

/**
 * Rounds money to the currency's own minor unit (two decimals when none is
 * given): fils for a KWD bill, whole yen for a JPY one (#1216).
 */
export { roundToScale as round2 };

/** A value rounded to the bill's own currency. */
// not money: wraps roundToScale with the bill's currency
export const roundFor = (payable: { currency?: string | null }, value: number): number =>
  roundToScale(value, payable.currency);

/** What a bill's payments add up to, in its currency. */
export const paidOf = (
  payable: { currency?: string | null },
  payments: ReadonlyArray<{ amount: number | string }>,
): number =>
  roundFor(
    payable,
    payments.reduce((sum, row) => sum + Number(row.amount), 0),
  );

/** What is still owed on a bill: its amount less what its payments brought in. */
export const outstandingOf = (
  payable: Pick<Payable, 'amount' | 'paidAmount'> & { currency?: string | null },
): number =>
  roundToScale(Number(payable.amount) - Number(payable.paidAmount ?? 0), payable.currency);

/**
 * What a bill brought in. A paid bill counts what its payments brought, or its
 * amount when it was marked paid without them; a credit note lowers the amount
 * after the money came in, and the money that came in stays what it was
 * (#1749). An open bill counts its payments, up to its amount.
 */
export const receivedOf = (payable: Pick<Payable, 'status' | 'amount' | 'paidAmount'>): number => {
  const amount = Number(payable.amount || 0);
  const paid = Number(payable.paidAmount || 0);
  return payable.status === PayableStatus.PAID ? Math.max(amount, paid) : Math.min(paid, amount);
};

/** Midnight UTC of the day. */
export const startOfDay = (date: Date): Date => {
  const copy = new Date(date);
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
};

/** `YYYY-MM-DD` of a date column or a `Date`. */
export const toDateString = (value: Date | string): string => toDay(value);

/**
 * The payable as a read returns it. `save` leaves the values just assigned
 * in the money and date columns, where every read has what Postgres sends:
 * one endpoint must not answer `50` and the next `"50.00"`. Money keeps the
 * bill's own currency's digits (12.345 for KWD).
 */
export function asStored(payable: Payable): Payable {
  const decimal = (value: number | string | null | undefined) =>
    Number(value ?? 0).toFixed(amountScaleOf(payable.currency)) as unknown as number;
  payable.amount = decimal(payable.amount);
  payable.paidAmount = decimal(payable.paidAmount);
  // A `date` column reads back as YYYY-MM-DD, not as the Date just assigned.
  if (payable.dueDate instanceof Date) {
    payable.dueDate = toDateString(payable.dueDate) as unknown as Date;
  }
  return payable;
}

/** What an unpaid bill reads as: overdue if its day has passed, else to pay. */
export function unpaidStatusOf(payable: Payable, today: string): PayableStatus {
  if (payable.status === PayableStatus.SCHEDULED) {
    return PayableStatus.SCHEDULED;
  }
  const due = payable.dueDate ? toDateString(payable.dueDate) : null;
  return due && due < today ? PayableStatus.OVERDUE : PayableStatus.TO_PAY;
}

/**
 * SQL: the bill (aliased `alias`) is overdue. Still open and past its due date on the workspace's
 * day (`today`, a bound date such as `:today`). Read from the date, as the Income list and the
 * ageing do, and not from the stored status: only the 08:00 sweep flips that, so a bill falling due
 * read as still to pay from midnight until then, and one sent already late all day (#1753).
 * False, never NULL, for a bill with no due date, so `NOT` of it keeps that bill.
 */
export const overdueSql = (alias: string, today: string): string =>
  `(${alias}.status NOT IN ('${PayableStatus.PAID}', '${PayableStatus.ARCHIVED}')
    AND ${alias}.due_date IS NOT NULL AND ${alias}.due_date < ${today})`;

/** The same rule for one bill in hand. */
export function isOverdueOn(payable: Pick<Payable, 'status' | 'dueDate'>, today: string): boolean {
  if (payable.status === PayableStatus.PAID || payable.status === PayableStatus.ARCHIVED) {
    return false;
  }
  return Boolean(payable.dueDate) && toDateString(payable.dueDate as Date) < today;
}

/**
 * What a bill stored as overdue reads as once its day has not come (its due date moved later, or
 * it has none): open again, part paid if money came in, else to pay. Every other bill keeps its
 * status. Never the other way round: only the morning sweep marks a bill overdue, so its notice
 * and webhook still go out (#1753).
 */
export function reopenedStatusOf(
  payable: Pick<Payable, 'status' | 'dueDate' | 'paidAmount'>,
  today: string,
): PayableStatus {
  if (payable.status !== PayableStatus.OVERDUE || isOverdueOn(payable, today)) {
    return payable.status;
  }
  return Number(payable.paidAmount ?? 0) > 0 ? PayableStatus.PARTIALLY_PAID : PayableStatus.TO_PAY;
}
