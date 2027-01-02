import { amountsOn, statesTotal } from '../../../common/utils/receipt-figures.util';
import * as W from '../receipt-lines/words';

/** Figures in cents. `change`: what the row adds to a total above it, or takes off. */
type Row = {
  figures: number[];
  change: number;
  /** Whether its figures have cents: "Tisch 4" is no money, "Tip 5" may be. */
  cents: boolean;
  reduces: boolean;
  /** Names a total, in the receipt's currency. */
  named: boolean;
  /** Names a total of everything and prints one figure. */
  states: boolean;
  tax: boolean;
  paid: boolean;
  points: boolean;
  tip: boolean;
  saved: boolean;
};

/** How many rows apart two figures can be and still explain each other. */
const NEAR = 16;
/** Cash is rounded to the nearest coin: a printed rounding is a few cents. */
const COIN = 5;
const MINUS = /[-−–]\s?(?:\p{Sc}|[A-Z]{3})?\s?\d|\d\s?[-−–]\s*$|\(\s?\d+[.,]\d{2}\s?\)/u;
/** "Grand total 55", "55 €", "55,-", "5 350 Ft": a figure without cents ends the row. */
const WHOLE =
  /(?<![\d.,:/]|\d-)(\d{1,3}(?:[ .,'’]\d{3})+|\d{1,6})(?:[.,][-−–0])?\s?(?:\p{Sc}|\p{L}{2,3})?$/u;

function toRow(text: string, own: boolean): Row {
  const printed = amountsOn(text).map(amount => Math.round(amount * 100));
  const whole = printed.length === 0 && /\p{L}/u.test(text) && WHOLE.exec(text.trimEnd());
  const figures = whole ? [Number(whole[1].replace(/\D/g, '')) * 100] : printed;
  const points = W.PAID_PART.test(text);
  const discount = points || W.DISCOUNT.test(text);
  const paid = (W.PAYMENT.test(text) || /(?<!\p{L})charged/iu.test(text)) && !discount;
  const reduces = !paid && (discount || MINUS.test(text));
  const amount = paid ? 0 : (figures.at(-1) ?? 0);
  const named = own && statesTotal(text);
  const tax = W.TAX.test(text);
  return {
    figures,
    change: reduces ? -amount : amount,
    cents: printed.length > 0,
    reduces,
    named,
    states:
      named && (!tax || W.INCLUDED.test(text)) && !W.SUBTOTAL.test(text) && figures.length === 1,
    tax,
    paid,
    points,
    tip: W.TIP.test(text),
    saved: W.SUMMARY.test(text),
  };
}

/** "Gesamtbetrag" with its figure on the next row: that row names the total. */
const withFigures = (rows: string[]): string[] =>
  rows.map((row, i) => {
    const above = rows[i - 1] ?? '';
    return statesTotal(above) && !/\d/.test(above) ? `${above} ${row}` : row;
  });

/** What rows that stand together between two others add up to. */
function stepsBetween(
  rows: Row[],
  above: number,
  below: number,
  counts: (row: Row) => boolean = () => true,
): Set<number> {
  const steps = new Set<number>();
  if (below - above > NEAR) {
    return steps;
  }
  const between = rows.slice(above + 1, below).filter(row => row.change !== 0);
  for (const counted of [between, between.filter(row => row.cents)]) {
    counted.forEach((_, from) => {
      let sum = 0;
      let says = false;
      for (const row of counted.slice(from)) {
        sum += row.change;
        says ||= counts(row);
        if (says) {
          steps.add(sum);
        }
      }
    });
  }
  return steps;
}

/** Whether such a row stands between two others. */
function standsBetween(rows: Row[], is: (row: Row) => boolean) {
  let count = 0;
  const upTo = rows.map(row => {
    count += is(row) ? 1 : 0;
    return count;
  });
  return (above: number, below: number) => upTo[below - 1] > upTo[above];
}

/**
 * Whether the receipt's own figures speak against the total read from it, so that nothing says what
 * it comes to. The rows are added up rather than told by their words, which every shop picks anew:
 *
 * - "Total 50, tip 5, 55": a later figure is this one with what stands between them;
 * - "Total 50, 60, change 10": this one is cash, an earlier figure with the change below it;
 * - "Total 50, 10, 40": this one is a part, and with its neighbours makes an earlier figure.
 *
 * Another row that names a total counts too when it is the larger one with nothing taken off, or
 * when the goods and the words came to different totals (not `agreed`). What was paid speaks against
 * the total only by such a sum, a tax or a discount that came first: the printed total stays when a
 * card was charged no more than a tip on top, or points paid a part.
 */
export function isContested(
  text: string,
  amount: number,
  agreed: boolean,
  inItsCurrency: (row: string) => boolean,
): boolean {
  const total = Math.round(amount * 100);
  const rows = withFigures(text.split('\n')).map(row => toRow(row, inItsCurrency(row)));
  const named = rows.findIndex(row => row.named && row.figures.includes(total));
  const at = named < 0 ? rows.findIndex(row => row.figures.includes(total)) : named;
  if (at < 0) {
    return false;
  }
  const reduced = standsBetween(rows, row => row.reduces);
  const points = standsBetween(rows, row => row.points);
  const below = rows.slice(at + 1);
  const figuresBelow = new Set(below.flatMap(row => row.figures));
  // The change stands close to the cash: as far as the first figure with cents.
  const first = below.slice(0, 3).findIndex(row => row.cents);
  const changeBelow = new Set(
    below.slice(0, Math.max(first, 0) + 1).flatMap(row => (row.tax ? [] : row.figures)),
  );

  const laterCounts = (row: Row, i: number) => {
    if (row.paid && rows[at].states && points(at, i)) {
      return false;
    }
    const steps = stepsBetween(rows, at, i, between => !(row.paid && between.tip));
    // "Cash 70, change 13.90": what was kept is printed nowhere.
    const beside = row.paid
      ? [rows[i - 1], rows[i + 1]].flatMap(other => other?.figures ?? [])
      : [];
    const kept = row.figures.flatMap(cash => beside.map(change => cash - change));
    return (
      row.figures.some(figure => steps.has(figure - total)) ||
      kept.some(figure => Math.abs(figure - total) > COIN && steps.has(figure - total)) ||
      (row.states && (!row.paid || reduced(at, i)) && (!agreed || row.figures[0] > total))
    );
  };
  const earlierCounts = (row: Row, i: number) => {
    const steps = stepsBetween(rows, i, at);
    const roundings = [...steps].filter(step => Math.abs(step) <= COIN);
    return (
      (row.states && !agreed) ||
      row.figures.some(figure =>
        figure > total
          ? points(i, at) || (!reduced(i, at) && (row.named || steps.has(figure - total)))
          : !steps.has(total - figure) &&
            [0, ...roundings].some(cents =>
              (row.named ? figuresBelow : changeBelow).has(total - figure - cents),
            ),
      )
    );
  };
  return rows.some((row, i) => {
    const saving = row.saved && !(i > at && reduced(at, i));
    if (i === at || saving || row.figures.includes(total)) {
      return false;
    }
    return i > at ? laterCounts(row, i) : earlierCounts(row, i);
  });
}
