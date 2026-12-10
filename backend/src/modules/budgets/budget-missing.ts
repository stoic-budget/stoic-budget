import type { MissingRate } from '../../contracts/money/rated';
import { earliestMissing, gapOf } from '../exchange-rates/missing-days';
import { localDay, parseDateOnly } from './budget-period.util';

/**
 * The currencies a budget's rows could not be converted from, each with the earliest day a manual
 * rate must cover. Every unconverted row counts, as `pastPeriods` marks a period unrated on any of them.
 */
export function missingFromRows(
  rows: Array<{
    date: string | Date;
    currency: string;
    amount: number;
    value: number | null;
    to?: string;
  }>,
): MissingRate[] {
  return earliestMissing(
    rows
      .filter(row => row.value === null)
      .map(row => gapOf(row.currency, localDay(parseDateOnly(row.date)), row.to)),
  );
}
