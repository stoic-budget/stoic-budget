import { amountsOn, statesTotal } from '../../../common/utils/receipt-figures.util';
import { DISCOUNT, INCLUDED, PAID_PART, SUBTOTAL, SUMMARY, TAX } from '../receipt-lines/words';

/** "Amount paid", "Total paid": cash, or what a card was charged with a tip or after points. */
const HANDED_OVER = /(?<!\p{L})(?:amount|total)\s*(?:charged|paid)(?!\p{L})/iu;
const BALANCE = /(?<!\p{L})balance due(?!\p{L})/iu;

const namesTotal = (row: string) => statesTotal(row) || BALANCE.test(row);

/** What a row says the receipt comes to: it names a total and prints one figure, there or below. */
function totalOn(rows: string[], at: number): number | undefined {
  const row = rows[at];
  const partial = SUBTOTAL.test(row) || SUMMARY.test(row) || (TAX.test(row) && !INCLUDED.test(row));
  if (partial || !namesTotal(row)) {
    return undefined;
  }
  const own = amountsOn(row);
  const figures = own.length > 0 ? own : amountsOn(rows[at + 1] ?? '');
  return figures.length === 1 ? figures[0] : undefined;
}

/** Whether a row with the word stands between two rows. */
function between(rows: string[], word: RegExp): (a: number, b: number) => boolean {
  let count = 0;
  const upTo = rows.map(row => {
    count += word.test(row) ? 1 : 0;
    return count;
  });
  return (a, b) => upTo[Math.max(a, b) - 1] > (upTo[Math.min(a, b)] ?? 0);
}

/**
 * Whether the receipt names another total than the one read, so that nothing says which it is: a
 * sum before a tip, tax or discount, or the part of one tax rate. When the goods and the words came
 * to the same total (`agreed`), only a total that should count before it speaks against it: of two,
 * the later one, unless it is smaller and nothing was taken off between them. What was handed over
 * counts only under a reduction: the printed total stays when a card was charged a tip, or points
 * paid a part.
 */
export function isContested(
  text: string,
  total: number,
  agreed: boolean,
  inItsCurrency: (row: string) => boolean,
): boolean {
  const rows = text.split('\n');
  const first = rows.findIndex(row => namesTotal(row) && amountsOn(row).includes(total));
  const sure = agreed && !HANDED_OVER.test(rows[first] ?? '');
  const reducedBetween = between(rows, DISCOUNT);
  const pointsBetween = between(rows, PAID_PART);
  return rows.some((row, at) => {
    const other = totalOn(rows, at);
    if (other === undefined || other === total || !inItsCurrency(row)) {
      return false;
    }
    const reduced = reducedBetween(first, at);
    const points = pointsBetween(first, at);
    if (HANDED_OVER.test(row)) {
      return first < 0 || (reduced && !points);
    }
    const below = at > first;
    const laterCounts = reduced || (below ? other > total : total > other);
    return !sure || laterCounts === below;
  });
}
