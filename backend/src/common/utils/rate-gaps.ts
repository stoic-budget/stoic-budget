import type { MissingRate } from '../../contracts/money/rated';
import { localDay } from '../../modules/budgets/budget-period.util';

/**
 * The currencies a subscription page could not convert, each with the earliest day it was asked
 * for: a figure that added one is `null` (`known`), never a face-value or left-out sum, and a
 * manual rate that starts on `firstDay` makes it known again.
 */
export function rateGaps() {
  const firstDays = new Map<string, string>();
  return {
    /** Remember that `currency` had no rate on `day`. */
    note(currency: string, day: Date): void {
      const code = currency.toUpperCase();
      const text = localDay(day);
      const known = firstDays.get(code);
      if (known === undefined || text < known) firstDays.set(code, text);
    },
    isMissing: (currency: string): boolean => firstDays.has(currency.toUpperCase()),
    known: <T>(value: T): T | null => (firstDays.size > 0 ? null : value),
    /** What the answer names: the codes, and each with the day a manual rate must cover. */
    report(): { missingRates?: string[]; missing?: MissingRate[] } {
      if (firstDays.size === 0) return {};
      const codes = [...firstDays.keys()].sort();
      return {
        missingRates: codes,
        missing: codes.map(currency => ({ currency, firstDay: firstDays.get(currency) as string })),
      };
    },
  };
}
