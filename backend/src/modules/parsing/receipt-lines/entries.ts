// A stretch of rows read as a list of goods and reductions.
import type { Line } from './lines';

export type Options = {
  /** A reduction after the item belongs to it, or to the basket. */
  discounts: 'item' | 'basket';
  /** A "2 x 1,50" row with no amount of its own, not repeated by a neighbour, is a line. */
  loneQuantity: boolean;
  /** Where the name of an amount-only row is. */
  name: 'above' | 'below';
};

/** `joined`: the name came from a row above the amount. */
export type Entry = { name: string; cents: number; row: number; joined: boolean };

function lastPriced(items: Entry[]): Entry | undefined {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (items[i].cents > 0) {
      return items[i];
    }
  }
  return undefined;
}

export function entries(lines: Line[], start: number, end: number, o: Options): Entry[] {
  const items: Entry[] = [];
  let pending: string[] = [];
  let reduced = false;
  let summed = false;
  const off: number[] = [];
  for (let i = start; i < end; i += 1) {
    const l = lines[i];
    const prev = lastPriced(items);
    // Sums, "you saved", rounding and "of which" rows are never goods.
    if ((l.total || l.subtotal || l.summary) && l.amount !== undefined && !l.discount) {
      pending = [];
      summed = true;
      continue;
    }
    // Change given back under the sum is not one of the goods either.
    if (summed && l.change) {
      continue;
    }
    if (l.rounding || l.heading || (l.ofWhich && prev && !l.discount)) {
      continue;
    }
    let cents = l.amount;
    if (cents === undefined && l.product !== undefined && o.loneQuantity) {
      const near = [lines[i - 1], lines[i + 1]].some(
        n => n?.amount !== undefined && Math.abs(n.amount - l.product!) <= 1,
      );
      if (!near) {
        cents = l.product;
      }
    }
    if (cents === undefined) {
      // "Barcode:" labels a number, not goods.
      if (l.name && !l.discount && !l.name.endsWith(':')) {
        if (o.name === 'below' && prev && !prev.name && prev.row === i - 1) {
          prev.name = l.name;
        } else {
          pending = [...pending.slice(-1), l.name];
        }
      }
      continue;
    }
    if (cents === 0) {
      pending = [];
      continue;
    }
    // "*1 =492.00" under the row that already gave 492.00 says it again.
    if (l.bare && prev && cents === prev.cents && i - prev.row === 1 && l.text.includes('=')) {
      prev.row = i;
      continue;
    }
    if (cents < 0 || (l.discount && prev)) {
      const cut = Math.abs(cents);
      pending = [];
      // "All reductions: -27.08" repeats the ones above.
      if (off.length > 1 && cut === off.reduce((s, c) => s + c, 0)) {
        continue;
      }
      off.push(cut);
      // Only a reduction printed right under a line is that line's.
      // Several reductions in a row after one item are coupons for the basket, not all that item's.
      const stacked = (lines[i + 1]?.amount ?? 0) < 0 && (lines[i + 2]?.amount ?? 0) < 0;
      const under =
        prev &&
        !stacked &&
        !l.deposit &&
        i - prev.row <= 2 &&
        !lines.slice(prev.row + 1, i).some(x => x.total || x.subtotal);
      if (o.discounts === 'item' && under && prev.cents > cut) {
        prev.cents -= cut;
        reduced = true;
      } else {
        items.push({ name: l.name || 'Discount', cents: -cut, row: i, joined: false });
      }
      continue;
    }
    // "6,00 / -0,66 / 5,34": the price after the reduction, printed again.
    // A slanted photo can put the next item's name on that row: keep it for the next price.
    if (reduced && prev && cents === prev.cents) {
      reduced = false;
      if (l.name) {
        pending = [l.name];
      }
      continue;
    }
    reduced = false;
    if (l.payment && !l.product && !l.name) {
      continue;
    }
    // A "2 x 1,50" row often carries only the tail of a name that started above.
    const tail = l.product !== undefined && (l.name.match(/\p{L}/gu)?.length ?? 0) < 8;
    const joined = o.name === 'above' && (!l.name || tail) && pending.length > 0;
    const name = joined ? [...pending, l.name].join(' ').trim() : l.name;
    items.push({ name, cents, row: i, joined: joined && !l.name });
    pending = [];
  }
  return items;
}
