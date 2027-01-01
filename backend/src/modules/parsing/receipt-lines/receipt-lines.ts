// A list is `checked` only when a reading of the rows adds up to a printed total to the cent and
// every line has a real name. Anything less certain is a `draft` with what is missing, or nothing.
import { type Entry, entries, type Options } from './entries';
import { isRealName, type Line, toLines } from './lines';
import type { Row } from './rows';

type Item = { name: string; amount: number };
export type ReceiptLines = {
  outcome: 'checked' | 'draft' | 'none';
  total: number | null;
  items: Item[];
  /** total - sum of the lines, for a draft with a total. */
  difference?: number;
};

type Total = { cents: number; rank: number };

/** Amounts that can be the total: beside a total word (or under it), or printed twice. */
function totals(lines: Line[]): Total[] {
  const found = new Map<number, number>();
  const where = new Map<number, number>();
  const add = (cents: number | undefined, rank: number, at = 0) => {
    if (!cents || cents <= 0) {
      return;
    }
    found.set(cents, Math.min(rank, found.get(cents) ?? rank));
    if (rank === 0) {
      where.set(cents, at);
    }
  };
  lines.forEach((l, i) => {
    const below = lines[i + 1]?.name ? undefined : lines[i + 1]?.amount;
    // A total is often set apart from the price column, so any figure on its row counts.
    // "Total discount 0,70" is a total of something else.
    if (l.total && !l.tax && !l.discount) {
      add(l.last ?? below, 0, i);
    } else if (l.total) {
      add(l.last, 1);
    }
    if (l.payment) {
      add(l.amount, 2);
    }
  });
  const seen = new Map<number, number>();
  for (const l of lines) {
    if (l.last && l.last > 0) {
      seen.set(l.last, (seen.get(l.last) ?? 0) + 1);
    }
  }
  for (const [cents, n] of seen) {
    if (n > 1) {
      add(cents, 3);
    }
  }
  // A total word misread or missing: a later row may still equal the sum of the rows above it.
  for (const cents of seen.keys()) {
    add(cents, 4);
  }
  // Of two totals the later one is what was paid: a sum before a reduction comes first.
  return [...found]
    .map(([cents, rank]) => ({ cents, rank }))
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        (where.get(b.cents) ?? 0) - (where.get(a.cents) ?? 0) ||
        b.cents - a.cents,
    );
}

const OPTIONS: Options[] = (['item', 'basket'] as const).flatMap(discounts =>
  [false, true].flatMap(loneQuantity =>
    (['above', 'below'] as const).map(name => ({ discounts, loneQuantity, name })),
  ),
);

/** Where the list may stop: at a total or subtotal word, or at the total printed bare. */
function ends(lines: Line[], total: number): number[] {
  return lines.flatMap((l, i) =>
    i > 0 && (l.total || l.subtotal || l.tax || l.payment || l.amount === total || l.last === total)
      ? [i]
      : [],
  );
}

type Target = { cents: number; taxed: boolean };

/** Sums the lines may come to: the total, or what it was before tax on top or cash rounding. */
function targets(lines: Line[], total: number): Target[] {
  const taxes = lines
    .filter(l => l.tax && !l.subtotal && !l.total && l.amount! > 0)
    .map(l => l.amount!);
  const all = taxes.reduce((s, t) => s + t, 0);
  const before = [...taxes, all]
    .filter(t => t > 0 && t < total * 0.3)
    .map(t => ({ cents: total - t, taxed: true }));
  const rounded = lines.flatMap(l =>
    l.rounding && l.last && l.last < 100 ? [total - l.last, total + l.last] : [],
  );
  return [...[total, ...rounded].map(cents => ({ cents, taxed: false })), ...before];
}

const sum = (items: Entry[]) => items.reduce((s, i) => s + i.cents, 0);

type Reading = { cents: number; priced: boolean };
type Stretches = {
  /** What a stretch of rows comes to. */
  sumOf: (start: number, end: number, option: number) => Reading;
  itemsOf: (start: number, end: number, option: number) => Entry[];
  /** Counts work against the limit; false once it is used up. */
  spend: (steps: number) => boolean;
};

// The longest receipt tried (75 rows) took 0.2 million steps; this many take about a second.
const MAX_STEPS = 20_000_000;

/**
 * Every total is tried on the same stretches of rows, so each is summed once. The search runs in
 * the backend itself and grows with the cube of the rows: without the limit a crafted scan of a few
 * pages would hold the server, or use up its memory. Past the limit nothing adds up.
 */
function stretches(lines: Line[]): Stretches {
  const known = new Map<number, Reading>();
  let left = MAX_STEPS;
  const spend = (steps: number) => {
    left -= steps;
    return left > 0;
  };
  const itemsOf = (start: number, end: number, option: number) => {
    spend(end - start);
    return entries(lines, start, end, OPTIONS[option]);
  };
  const sumOf = (start: number, end: number, option: number) => {
    const key = (start * (lines.length + 1) + end) * OPTIONS.length + option;
    let reading = known.get(key);
    if (!reading) {
      const items = itemsOf(start, end, option);
      reading = { cents: sum(items), priced: items.some(i => i.cents > 0) };
      known.set(key, reading);
    }
    return reading;
  };
  return { sumOf, itemsOf, spend };
}

/** A sum before tax counts only when it is printed on a row of its own, not as one of the goods. */
const reaches = (lines: Line[], items: Entry[], cents: number, wanted: Target[]) =>
  wanted.some(
    w =>
      w.cents === cents &&
      (!w.taxed || lines.some((l, i) => l.amount === w.cents && !items.some(e => e.row === i))),
  );

/** The rows with figures before the first item: an address or a register number, not goods. */
const headerOnly = (lines: Line[], start: number) =>
  lines.slice(0, start).filter(l => l.amount !== undefined && l.name && !l.total && !l.payment)
    .length <= 1;

/** The first reading that adds up. `named`: every line must say what it is. */
function search(lines: Line[], read: Stretches, total: Total, named: boolean): Entry[] | null {
  const wanted = targets(lines, total.cents);
  const sums = new Set(wanted.map(w => w.cents));
  read.spend(lines.length);
  const starts = [0];
  // Header rows that carry a number may precede the first item.
  for (let i = 0; i < lines.length && starts.length < 8; i += 1) {
    if (lines[i].amount !== undefined) {
      starts.push(i + 1);
    }
  }
  for (const start of starts) {
    if (start > 0 && !headerOnly(lines, start)) {
      continue;
    }
    for (const end of ends(lines, total.cents)) {
      if (end <= start) {
        continue;
      }
      for (let option = 0; option < OPTIONS.length; option += 1) {
        if (!read.spend(1)) {
          return null;
        }
        const { cents, priced } = read.sumOf(start, end, option);
        // A reduction printed on the closing row itself ("discount 0.05-  to pay 60.50").
        const less = lines[end].less.find(c => Math.abs(total.cents - cents) === c);
        if (!priced || (!sums.has(cents) && less === undefined)) {
          continue;
        }
        const items = read.itemsOf(start, end, option);
        read.spend(lines.length * wanted.length);
        const exact = reaches(lines, items, cents, wanted);
        const closing = exact ? undefined : less;
        if (!exact && closing === undefined) {
          continue;
        }
        if (named && items.some(i => !isRealName(i.name))) {
          continue;
        }
        // Without a total word or a second printing, ask for a longer agreement.
        if (total.rank >= 4 && items.length < 3) {
          continue;
        }
        if (items.length === 1 && total.rank > 0) {
          continue;
        }
        if (closing === undefined) {
          return items;
        }
        const cut = cents > total.cents ? -closing : closing;
        return [...items, { name: 'Discount', cents: cut, row: end, joined: false }];
      }
    }
  }
  return null;
}

/** What could be read when nothing adds up: the goods between the header and the first sum. */
function best(lines: Line[]): Entry[] {
  const first = lines.findIndex(
    l => l.name && (l.amount ?? 0) > 0 && !l.total && !l.tax && !l.payment,
  );
  if (first < 0) {
    return [];
  }
  // A name on the row above the first price belongs to it.
  const start = Math.max(0, first - 1);
  const stop = lines.findIndex(
    (l, i) => i > first && (l.total || l.subtotal || (l.tax && l.amount !== undefined)),
  );
  return entries(lines, start, stop < 0 ? lines.length : stop, {
    discounts: 'item',
    loneQuantity: false,
    name: 'above',
  });
}

const out = (items: Entry[]): Item[] => items.map(i => ({ name: i.name, amount: i.cents / 100 }));

/** Reads the list of goods and the total off a receipt's rows. */
export function readReceiptLines(rows: Row[]): ReceiptLines {
  const lines = toLines(rows);
  const candidates = totals(lines);
  const read = stretches(lines);
  // For a draft, the first figure beside a total word: a second currency or a tax table comes after.
  const named = lines.find(l => l.total && !l.tax && !l.discount && l.last)?.last;
  const stated = named ? { cents: named, rank: 0 } : (candidates.find(c => c.rank <= 2) ?? null);
  const draft = (items: Entry[], total: number | null): ReceiptLines => ({
    outcome: 'draft',
    total: total === null ? null : total / 100,
    items: out(items),
    ...(total === null ? {} : { difference: (total - sum(items)) / 100 }),
  });
  for (const total of candidates) {
    const items = search(lines, read, total, true);
    if (!items) {
      continue;
    }
    // One line equal to the total is likely a heading when a row above named it, or when other
    // priced rows come to the same figure.
    if (items.length === 1) {
      const others = lines.filter(
        (l, i) =>
          i > items[0].row &&
          l.name &&
          l.amount! > 0 &&
          l.amount! < total.cents &&
          !(l.total || l.subtotal || l.tax || l.payment),
      );
      const cometo =
        others.length > 1 && others.reduce((sum, l) => sum + l.amount!, 0) === total.cents;
      if (items[0].joined || cometo) {
        return draft(items, total.cents);
      }
    }
    // A total word states another figure: lines that reach some other amount prove nothing.
    if (total.rank >= 3 && candidates[0].rank === 0) {
      return draft(items, candidates[0].cents);
    }
    return { outcome: 'checked', total: total.cents / 100, items: out(items) };
  }
  for (const total of candidates.filter(c => c.rank <= 2)) {
    const items = search(lines, read, total, false);
    if (items) {
      return draft(items, total.cents);
    }
  }
  const items = best(lines);
  if (items.length) {
    return draft(items, stated?.cents ?? null);
  }
  return { outcome: 'none', total: stated ? stated.cents / 100 : null, items: [] };
}
