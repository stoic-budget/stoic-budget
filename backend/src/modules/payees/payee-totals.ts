import { roundToScale } from '../../common/utils/money.util';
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

/** What the page shows of a total, to the currency's own decimals: no amount while a row has no rate. */
export const figuresOf = ({ count, amount, lastSeen, unrated }: PayeeTotal, currency: string) => ({
  count,
  amount: unrated ? null : roundToScale(amount, currency),
  lastSeen,
});

/**
 * A day's rows of one amount, of one payee or (`payeeId` null) of none, or
 * (`hidden`) another member's private ones.
 */
export type PayeeDayRow = DayRow<'count' | 'purchases' | 'amount'> & {
  payeeId: string | null;
  hidden?: boolean;
  lastSeen: string | Date;
};

/**
 * One total per payee from its day rows, largest first (see `rankKnown`), one
 * for the rows without a payee and one for other members' private rows; those
 * two are not ranked with the payees.
 */
export function rankedPayees(
  rows: PayeeDayRow[],
  convert: DayConvert,
  target: string,
): {
  ranked: Array<[string, PayeeTotal]>;
  withoutPayee: PayeeTotal | null;
  othersPrivate: PayeeTotal | null;
} {
  const byPayee = new Map<string, PayeeTotal>();
  let withoutPayee: PayeeTotal | null = null;
  let othersPrivate: PayeeTotal | null = null;
  for (const row of rows) {
    const known = row.hidden
      ? othersPrivate
      : row.payeeId === null
        ? withoutPayee
        : byPayee.get(row.payeeId);
    const entry: PayeeTotal = known ?? { count: 0, amount: 0, lastSeen: null, unrated: false };
    entry.count += Number(row.purchases);
    const converted = convertRows(convert, row, target);
    entry.amount += converted;
    // A row that came out as 0 for want of a rate.
    if (wasLeftOut(convert, row, converted)) entry.unrated = true;
    const seen = toDateOnly(row.lastSeen);
    if (seen && (!entry.lastSeen || seen > entry.lastSeen)) {
      entry.lastSeen = seen;
    }
    if (row.hidden) othersPrivate = entry;
    else if (row.payeeId === null) withoutPayee = entry;
    else byPayee.set(row.payeeId, entry);
  }
  const ranked = rankKnown(
    byPayee,
    ([, total]) => (total.unrated ? null : total.amount),
    ([, a], [, b]) => b.count - a.count,
  );
  return { ranked, withoutPayee, othersPrivate };
}
