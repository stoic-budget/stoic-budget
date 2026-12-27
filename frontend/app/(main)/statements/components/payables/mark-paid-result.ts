import type { LateReason } from '@/app/lib/late-reasons-api';
import type {
  AddPayablePaymentInput,
  BookPayablePaymentInput,
  MarkPayablePaidInput,
} from '@/app/lib/payables-api';
import { type AmountState, amountMissing, type CashState, cashSource } from './MarkPaidFields';
import { halfUnitOf, toBillScale } from './payables-utils';

export type { CashState };

export type Mode = 'match' | 'cash' | 'plain';

/**
 * Settling in full keeps going through `mark-paid` — it guards against a
 * second payment and notifies the workspace. Anything else is one payment
 * among several.
 */
export type MarkPaidResult = (
  | { kind: 'full'; payload: MarkPayablePaidInput }
  | { kind: 'payment'; payload: AddPayablePaymentInput }
  /** The money of a payment recorded without it: where it went. */
  | { kind: 'book'; paymentId: string; payload: BookPayablePaymentInput }
) & { /** Paid after the due date: why, if the person said. */ lateReason?: LateReason };

export function buildResult(
  mode: Mode,
  selected: {
    transactionId: string | null;
    cash: CashState;
    amount: AmountState;
    outstanding: number;
    currency?: string;
  },
): MarkPaidResult | null {
  const amount = toBillScale(Number(selected.amount.amount), selected.currency);
  const fee = toBillScale(Number(selected.amount.feeAmount || 0), selected.currency);
  const slack = halfUnitOf(selected.currency);
  if (!Number.isFinite(amount) || amount <= 0 || amount > selected.outstanding + slack) {
    return null;
  }
  const settlesInFull = amount >= selected.outstanding - slack && fee <= 0;

  if (mode === 'match') {
    if (!selected.transactionId) {
      return null;
    }
    return settlesInFull
      ? { kind: 'full', payload: { linkedTransactionId: selected.transactionId } }
      : {
          kind: 'payment',
          payload: {
            amount,
            feeAmount: fee || undefined,
            linkedTransactionId: selected.transactionId,
          },
        };
  }
  if (mode === 'cash') {
    const { walletId, paidOn, categoryId, walletAmount } = selected.cash;
    if (!walletId || amountMissing(walletAmount)) {
      return null;
    }
    const source = cashSource(walletId, walletAmount);
    return settlesInFull
      ? {
          kind: 'full',
          payload: { ...source, paidOn, categoryId: categoryId || undefined },
        }
      : {
          kind: 'payment',
          payload: {
            amount,
            feeAmount: fee || undefined,
            paidOn,
            ...source,
            categoryId: categoryId || undefined,
          },
        };
  }
  return settlesInFull
    ? { kind: 'full', payload: {} }
    : { kind: 'payment', payload: { amount, feeAmount: fee || undefined } };
}

/** For a payment recorded without money: the bank row or the wallet it went into. */
export function buildBooking(
  mode: Mode,
  paymentId: string,
  selected: { transactionId: string | null; cash: CashState },
): MarkPaidResult | null {
  if (mode === 'match') {
    return selected.transactionId
      ? { kind: 'book', paymentId, payload: { linkedTransactionId: selected.transactionId } }
      : null;
  }
  if (mode === 'cash' && selected.cash.walletId && !amountMissing(selected.cash.walletAmount)) {
    return {
      kind: 'book',
      paymentId,
      payload: {
        ...cashSource(selected.cash.walletId, selected.cash.walletAmount),
        categoryId: selected.cash.categoryId || undefined,
      },
    };
  }
  return null;
}
