import type { MissingRate } from '../../contracts/money/rated';
import { localDay, parseDateOnly } from './budget-period.util';

/**
 * The currencies a budget's rows could not be converted from, each with the earliest day a manual
 * rate must cover. Every unconverted row counts, as `pastPeriods` marks a period unrated on any of them.
 */
export function missingFromRows(
  rows: Array<{ date: string | Date; currency: string; amount: number; value: number | null }>,
): MissingRate[] {
  const firstDays = new Map<string, string>();
  for (const row of rows) {
    if (row.value !== null) continue;
    const day = localDay(parseDateOnly(row.date));
    const known = firstDays.get(row.currency);
    if (known === undefined || day < known) firstDays.set(row.currency, day);
  }
  return [...firstDays]
    .map(([currency, firstDay]) => ({ currency, firstDay }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

/** One entry per currency, at its earliest day. */
export function mergeMissing(all: MissingRate[]): MissingRate[] {
  const earliest = new Map<string, string>();
  for (const { currency, firstDay } of all) {
    const known = earliest.get(currency);
    if (known === undefined || firstDay < known) earliest.set(currency, firstDay);
  }
  return [...earliest]
    .map(([currency, firstDay]) => ({ currency, firstDay }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}
