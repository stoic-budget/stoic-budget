import { minorPerMajor, roundToCurrency } from '../../common/utils/money.util';
import { minorUnitsOf } from '../../contracts/common/currency-minor-units';
import { type Payable, PayableStatus } from '../../entities/payable.entity';

/** Half a minor unit of the currency: the rounding slack money comparisons allow (0.005 for cents). */
export const halfUnit = (currency?: string | null): number => 0.5 / minorPerMajor(currency);

/**
 * Rounds money to the currency's own minor unit (two decimals when none is
 * given): fils for a KWD bill, whole yen for a JPY one (#1216).
 */
export const round2 = (value: number, currency?: string | null): number =>
  roundToCurrency(Number(value), currency);

/** A value rounded to the bill's own currency. */
export const roundFor = (payable: { currency?: string | null }, value: number): number =>
  round2(value, payable.currency);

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
): number => round2(Number(payable.amount) - Number(payable.paidAmount ?? 0), payable.currency);

/** Midnight UTC of the day. */
export const startOfDay = (date: Date): Date => {
  const copy = new Date(date);
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
};

/** `YYYY-MM-DD` of a date column or a `Date`. */
export const toDateString = (value: Date | string): string =>
  typeof value === 'string' ? value.slice(0, 10) : value.toISOString().slice(0, 10);

/**
 * The payable as a read returns it. `save` leaves the values just assigned
 * in the money and date columns, where every read has what Postgres sends:
 * one endpoint must not answer `50` and the next `"50.00"`. Money keeps the
 * bill's own currency's digits (12.345 for KWD).
 */
export function asStored(payable: Payable): Payable {
  const decimal = (value: number | string | null | undefined) =>
    Number(value ?? 0).toFixed(minorUnitsOf(payable.currency)) as unknown as number;
  payable.amount = decimal(payable.amount);
  payable.paidAmount = decimal(payable.paidAmount);
  // A `date` column reads back as YYYY-MM-DD, not as the Date just assigned.
  if (payable.dueDate instanceof Date) {
    payable.dueDate = toDateString(payable.dueDate) as unknown as Date;
  }
  return payable;
}

/** What an unpaid bill reads as: overdue if its day has passed, else to pay. */
export function unpaidStatusOf(payable: Payable): PayableStatus {
  if (payable.status === PayableStatus.SCHEDULED) {
    return PayableStatus.SCHEDULED;
  }
  const due = payable.dueDate ? toDateString(payable.dueDate) : null;
  return due && due < toDateString(new Date()) ? PayableStatus.OVERDUE : PayableStatus.TO_PAY;
}
