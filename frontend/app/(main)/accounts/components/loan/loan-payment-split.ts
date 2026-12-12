import type { LoanPaymentItem } from '@/app/lib/contracts';
import { amountScaleOf } from '@/app/lib/currency';
import { readTypedMoney } from '@/app/lib/typed-money';

/**
 * The typed interest, when it is a minor unit or more of the payment's
 * currency (a cent, a fils), with no finer digits, and at most the payment;
 * else null.
 */
export function interestFrom(typed: string, payment: number, currency?: string): number | null {
  const unit = 10 ** amountScaleOf(currency);
  const value = readTypedMoney(typed, currency);
  if (value === null || Math.abs(Math.round(value * unit) - value * unit) > 1e-6) {
    return null;
  }
  const minor = Math.round(value * unit);
  return minor >= 1 && minor <= Math.round(payment * unit) ? minor / unit : null;
}

/** What is left of a payment once the interest is taken off, in the currency's minor units. */
export function principalAfter(payment: number, interest: number, currency?: string): number {
  const unit = 10 ** amountScaleOf(currency);
  return (Math.round(payment * unit) - Math.round(interest * unit)) / unit;
}

/** What a payment row says under its amount. */
export type PaymentState =
  | { kind: 'split'; interest: number; principal: number }
  | { kind: 'blocked'; reason: NonNullable<LoanPaymentItem['blocked']> }
  | { kind: 'suggested'; interest: number; principal: number }
  | { kind: 'extra' };

export function paymentState(item: LoanPaymentItem): PaymentState {
  if (item.split) {
    return { kind: 'split', interest: item.split.interest, principal: item.split.principal };
  }
  if (item.blocked) {
    return { kind: 'blocked', reason: item.blocked };
  }
  if (item.suggestion && item.suggestion.interest > 0) {
    return {
      kind: 'suggested',
      interest: item.suggestion.interest,
      principal: item.suggestion.principal,
    };
  }
  return { kind: 'extra' };
}
