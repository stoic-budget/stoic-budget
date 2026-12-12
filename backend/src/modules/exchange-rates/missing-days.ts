import type { MissingRate } from '../../contracts';

/** A gap as the contract carries it: `to` only when it is not the workspace currency. */
export const gapOf = (currency: string, firstDay: string, to?: string): MissingRate =>
  to && to !== currency ? { currency, firstDay, to } : { currency, firstDay };

const keyOf = (currency: string, to?: string): string => (to ? `${currency}>${to}` : currency);

/** Several parts' gaps as one: each pair once, with the earliest day any part needs it from. */
export function earliestMissing(...parts: Array<readonly MissingRate[]>): MissingRate[] {
  const first = new Map<string, MissingRate>();
  for (const gap of parts.flat()) {
    const key = keyOf(gap.currency, gap.to);
    const known = first.get(key);
    if (known === undefined || gap.firstDay < known.firstDay) first.set(key, gap);
  }
  return [...first.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, gap]) => ({ ...gap }));
}

/** Left-out days (pair to day), as `noteMissing` keeps them. */
export const missingFromDays = (days: ReadonlyMap<string, string>): MissingRate[] =>
  [...days].map(([key, firstDay]) => {
    const [currency, to] = key.split('>');
    return gapOf(currency, firstDay, to);
  });

/** The currencies of those, each once: what a list of codes names. */
export const missingCodes = (days: ReadonlyMap<string, string>): string[] => [
  ...new Set([...days.keys()].map(key => key.split('>')[0])),
];

/**
 * Notes that a row of `currency` on `day` had no rate, keeping the earliest such day. `to` is
 * given when the rate has to lead into another currency than the workspace's.
 */
export const noteMissing = (
  days: Map<string, string>,
  currency: string,
  day: string,
  to?: string,
): void => {
  const key = keyOf(currency, to === currency ? undefined : to);
  const known = days.get(key);
  if (known === undefined || day < known) days.set(key, day);
};
