import type { Payable } from '../../entities/payable.entity';
import type { SeriesToProject } from './commitment-projections';

/** What a bill takes from spendable money, given its occurrence date and the amount it asks for. */
export type SpendableShare = (bill: Payable, occurrenceDate: unknown, amount: number) => number;

/**
 * A bill of a loan set on a spendable account (a credit card) moves money from
 * one spendable account to another: the card's debt is in the opening balance
 * already, so counting the payment takes it twice (#1119). Only its interest
 * part, from the loan's schedule (`SeriesToProject.interest`), leaves spendable
 * money. Every other bill, a loan account's included (a loan is not spendable
 * money), takes its whole amount.
 */
export function spendableShareOf(series: readonly SeriesToProject[]): SpendableShare {
  const interest = new Map<string, Map<string, number>>();
  for (const { newest, interest: byDate } of series) {
    if (newest.loanWalletId && byDate) interest.set(newest.loanWalletId, byDate);
  }
  return (bill, occurrenceDate, amount) => {
    const byDate = bill.loanWalletId ? interest.get(bill.loanWalletId) : undefined;
    if (!byDate) return amount;
    return Math.min(amount, byDate.get(String(occurrenceDate ?? '').slice(0, 10)) ?? 0);
  };
}
