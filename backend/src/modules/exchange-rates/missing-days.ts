import type { MissingRate } from '../../contracts';

/** Several parts' gaps as one: each currency once, with the earliest day any part needs it from. */
export function earliestMissing(...parts: Array<readonly MissingRate[]>): MissingRate[] {
  const first = new Map<string, string>();
  for (const { currency, firstDay } of parts.flat()) {
    const known = first.get(currency);
    if (known === undefined || firstDay < known) first.set(currency, firstDay);
  }
  return [...first.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, firstDay]) => ({ currency, firstDay }));
}

/** Left-out days (currency to day), as the cash and debt series keep them. */
export const missingFromDays = (days: ReadonlyMap<string, string>): MissingRate[] =>
  [...days].map(([currency, firstDay]) => ({ currency, firstDay }));

/** Notes that a row of `currency` on `day` had no rate, keeping the earliest such day. */
export const noteMissing = (days: Map<string, string>, currency: string, day: string): void => {
  const known = days.get(currency);
  if (known === undefined || day < known) days.set(currency, day);
};
