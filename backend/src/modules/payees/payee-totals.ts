import { rankKnown } from '../../common/utils/rank.util';
import {
  convertRows,
  type DayConvert,
  type DayRow,
  wasLeftOut,
} from '../exchange-rates/day-converter';
import { toDateOnly } from './payee-flows';

export interface PayeeTotal {
  count: number;
  amount: number;
  lastSeen: string | null;
  /** A row had no rate: the payee's figure is a dash, and payees are not ranked by amount. */
  unrated: boolean;
}

/** One total per payee from its day rows, largest first (see `rankKnown`). */
export function rankedPayees(
  rows: Array<DayRow<'payeeId' | 'count' | 'purchases' | 'amount'> & { lastSeen: string | Date }>,
  convert: DayConvert,
  target: string,
): Array<[string, PayeeTotal]> {
  const byPayee = new Map<string, PayeeTotal>();
  for (const row of rows) {
    const entry = byPayee.get(row.payeeId) ?? {
      count: 0,
      amount: 0,
      lastSeen: null,
      unrated: false,
    };
    entry.count += Number(row.purchases);
    const converted = convertRows(convert, row, target);
    entry.amount += converted;
    // A row that came out as 0 for want of a rate.
    if (wasLeftOut(convert, row, converted)) entry.unrated = true;
    const seen = toDateOnly(row.lastSeen);
    if (seen && (!entry.lastSeen || seen > entry.lastSeen)) {
      entry.lastSeen = seen;
    }
    byPayee.set(row.payeeId, entry);
  }
  return rankKnown(
    byPayee,
    ([, total]) => (total.unrated ? null : total.amount),
    ([, a], [, b]) => b.count - a.count,
  );
}
