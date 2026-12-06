import { toDay } from '../../common/recurrence/date-only';
import type { LoanTerms } from '../../entities/loan-terms.entity';
import type { LoanPlanInput } from './engine/loan-plan';

/** Stored terms as the schedule engine takes them. */
export function planInputOf(terms: LoanTerms, currency?: string): LoanPlanInput {
  return {
    principal: Number(terms.principal),
    startDate: toDay(terms.startDate),
    termMonths: terms.termMonths,
    paymentDay: terms.paymentDay,
    method: terms.method,
    dayCount: terms.dayCount,
    annualRate: Number(terms.annualRate),
    rateChanges: terms.rateChanges,
    extraPayments: terms.extraPayments,
    recurringExtras: terms.recurringExtra ? [terms.recurringExtra] : [],
    extraMode: terms.extraMode,
    currency,
  };
}
