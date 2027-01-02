// What each row is: its amount in the price column, quantity x unit price, its name, its keywords.
import { namesClosingTotal } from '../../../common/utils/receipt-figures.util';
import type { Money } from './money';
import type { Row } from './rows';
import * as W from './words';

export type Line = {
  row: number;
  text: string;
  /** The amount in the price column, in cents, signed. */
  amount?: number;
  /** The rightmost figure, in the column or not. */
  last?: number;
  /** quantity x unit price, when the row states them. */
  product?: number;
  name: string;
  /** Negative amounts on the row besides its own. */
  less: number[];
  /** No words of its own: figures, codes, units. */
  bare: boolean;
  total: boolean;
  subtotal: boolean;
  tax: boolean;
  discount: boolean;
  deposit: boolean;
  payment: boolean;
  /** Cash given back. */
  change: boolean;
  summary: boolean;
  rounding: boolean;
  ofWhich: boolean;
  heading: boolean;
};

const N = '\\d+(?:[.,]\\d{1,3})?';
const UNIT = '(?:kg|g|l|ml|szt|шт\\.?|st|stk|pcs|pc|יחידה|ks|db)?';
const PRICE = '\\d+[.,]\\d{2}';
const TIMES = '(?:[x×*@хХ]|(?<= )[a](?= ))';
// "2 x 3,99", "0,708kg*10,99=", "3 @ 2.99"; and the other way round: "267.00*1шт", "13.90 X 2"
const QTY_FIRST = new RegExp(
  `(?<![\\d.,])(${N})\\s*${UNIT}\\s*${TIMES}\\s*[€£$₪]?\\s*(${PRICE})(?!\\d)`,
  'iu',
);
const PRICE_FIRST = new RegExp(
  `(?<![\\d.,])(${PRICE})\\s*${UNIT}\\s*[x×*хХ]\\s*(${N})\\s*${UNIT}(?![\\d]|[.,]\\d)`,
  'iu',
);

const num = (s: string) => Number(s.replace(',', '.'));

/** Where line amounts end: the x position most rows' last amount shares. */
function priceColumn(rows: Row[], width: number): number {
  const ends = rows.flatMap(r => r.money.slice(-1).map(m => m.xEnd));
  let best = { x: 0, n: 0 };
  for (const x of ends) {
    const n = ends.filter(e => Math.abs(e - x) < 0.06 * width).length;
    if (n > best.n || (n === best.n && x > best.x)) {
      best = { x, n };
    }
  }
  return best.x;
}

function nameOf(text: string, cut: Array<[number, number]>): string {
  let out = text;
  for (const [from, to] of [...cut].sort((a, b) => b[0] - a[0])) {
    out = `${out.slice(0, from)} ${out.slice(to)}`;
  }
  return (
    out
      .replace(/\d{6,}/g, ' ')
      // A VAT column between the name and the price.
      .replace(/(?:НДС|ПДВ)\s*\d{1,2}(?:[.,]\d+)?\s*%/giu, ' ')
      .replace(/[€£$₪¥₸₴₽=*×@%|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** Whether a name says what was bought, not only how much of it. */
export const isRealName = (name: string): boolean => {
  const said = name.replace(W.UNITS, ' ');
  // Two characters name a thing in Chinese and Japanese ("牛乳"), three letters elsewhere.
  const cjk = said.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu)?.length ?? 0;
  return cjk >= 2 || (said.match(/\p{L}/gu)?.length ?? 0) >= 3;
};

// A Cyrillic receipt is often read with Latin look-alikes inside its words.
const LOOKALIKE: Record<string, string> = Object.fromEntries(
  [...'ABCEHKMOPTXYaceopxy'].map((c, i) => [c, 'АВСЕНКМОРТХУасеорху'[i]]),
);
const plain = (text: string, cyrillic: boolean) =>
  cyrillic || /\p{Script=Cyrillic}/u.test(text)
    ? text.replace(/[A-Za-z]/g, c => LOOKALIKE[c] ?? c)
    : text;

const opensOrIsNoGesamt = (text: string) => !W.GESAMT.test(text) || W.GESAMT_FIRST.test(text);

/** What the reductions between two rows take off. */
const reduced = (lines: Line[], from: number, to: number) =>
  lines
    .slice(from + 1, to)
    .filter(l => l.discount || (l.amount ?? 0) < 0)
    .reduce((sum, l) => sum + Math.abs(l.amount ?? 0), 0);

/**
 * "Gesamtbetrag inkl. MwSt 59,50" names the tax, but its figure is the whole. Under a larger total
 * it is the part of one VAT rate ("Summe B inkl. 7% MwSt 10,00"), unless the reductions between
 * the two account for the difference.
 */
function isWhole(lines: Line[], at: number): boolean {
  const { total, text, last = 0 } = lines[at];
  if (!(total && W.INCLUDED.test(text))) {
    return false;
  }
  for (let i = at - 1; i >= 0; i -= 1) {
    const l = lines[i];
    // A "Gesamt" above is not marked as a total yet.
    const sums = l.total || (namesClosingTotal(l.text) && opensOrIsNoGesamt(l.text));
    if (sums && !l.tax && !l.discount && !l.payment && l.last !== undefined) {
      return last >= l.last - reduced(lines, i, at);
    }
  }
  return true;
}

/**
 * The text reader's total words count too: a list that misses one stops at the sum above it. They
 * are weaker, as they also head a price, a count of goods or the money handed over.
 */
function markClosingTotals(lines: Line[], rows: Row[]): Line[] {
  lines.forEach((l, i) => {
    l.tax &&= !isWhole(lines, i);
  });
  // Several figures on a row are the sums of a VAT table, printed below the total.
  const total = lines
    .map((l, i) => l.total && !l.tax && !l.discount && !l.payment && rows[i].money.length === 1)
    .lastIndexOf(true);
  // Below the last total only, and not "Payback Rabatt": that takes money off the total itself.
  const paidPart = lines.findIndex(
    (l, i) => i > total && !l.discount && W.PAID_PART.test(l.text) && (l.amount ?? 0) < 0,
  );
  const sum = lines[total]?.last;
  // "Betrag gesamt" under that total: larger than it, or what its reductions leave of it.
  const follows = (l: Line, at: number) =>
    sum !== undefined &&
    l.last !== undefined &&
    !W.PAID_PART.test(l.text) &&
    (l.last > sum || (l.last < sum && l.last === sum - reduced(lines, total, at)));
  lines.forEach((l, i) => {
    const closes =
      !l.total && i > total && (paidPart < 0 || i < paidPart) && !l.subtotal && !l.payment;
    if (closes && namesClosingTotal(l.text)) {
      l.total = opensOrIsNoGesamt(l.text) || follows(l, i);
      l.tax &&= !isWhole(lines, i);
    }
  });
  return lines;
}

/** Change is what is left of the cash: a total above and the change come to a figure above. */
function withChange(lines: Line[]): Line[] {
  return lines.map((l, i) => {
    const above = l.change && l.last ? lines.slice(0, i) : [];
    const printed = new Set(above.map(a => a.last));
    return { ...l, change: above.some(a => a.total && a.last && printed.has(a.last + l.last!)) };
  });
}

export function toLines(rows: Row[]): Line[] {
  if (rows.length === 0) {
    return [];
  }
  const width = Math.max(...rows.map(r => r.x1)) - Math.min(...rows.map(r => r.x0));
  const column = priceColumn(rows, width);
  // On a Cyrillic receipt a word such as СУМА may be read wholly in Latin look-alikes.
  const all = rows.map(r => r.text).join('');
  const cyrillic =
    (all.match(/\p{Script=Cyrillic}/gu)?.length ?? 0) > (all.match(/\p{L}/gu)?.length ?? 0) / 2;
  const lines = rows.map((r, row): Line => {
    const qty = QTY_FIRST.exec(r.text);
    const rev = qty ? null : PRICE_FIRST.exec(r.text);
    const match = qty ?? rev;
    let product: number | undefined;
    let unit: Money | undefined;
    if (match) {
      const [q, p] = qty ? [num(match[1]), num(match[2])] : [num(match[2]), num(match[1])];
      product = Math.round(q * p * 100 + 1e-6);
      unit = r.money.find(
        m =>
          m.from >= match.index &&
          m.to <= match.index + match[0].length + 1 &&
          m.cents === Math.round(p * 100),
      );
    }
    const inColumn = r.money.filter(m => m !== unit && m.xEnd > column - 0.13 * width);
    const last = inColumn.at(-1);
    const cut: Array<[number, number]> = r.money.map(m => [m.from, m.to]);
    if (match) {
      cut.push([match.index, match.index + match[0].length]);
    }
    const name = nameOf(r.text, cut);
    const said = plain(r.text, cyrillic);
    const is = (a: RegExp, b?: RegExp) => a.test(said) || a.test(r.text) || Boolean(b?.test(said));
    const subtotal = is(W.SUBTOTAL, W.SUBTOTAL_CJK);
    return {
      row,
      text: r.text,
      amount: last && (last.negative ? -last.cents : last.cents),
      product,
      last: r.money.at(-1)?.cents,
      less: r.money.filter(m => m.negative && m !== last).map(m => m.cents),
      name: isRealName(name) ? name : '',
      bare: !isRealName(name),
      total: !subtotal && is(W.TOTAL, W.TOTAL_CJK),
      subtotal,
      tax: is(W.TAX, W.TAX_CJK),
      discount: is(W.DISCOUNT, W.DISCOUNT_CJK),
      deposit: is(W.DEPOSIT),
      payment: is(W.PAYMENT, W.PAYMENT_CJK),
      change: is(W.CHANGE, W.CHANGE_CJK),
      summary: is(W.SUMMARY),
      rounding: is(W.ROUNDING),
      ofWhich: is(W.OF_WHICH),
      heading: W.HEADING.test(r.text),
    };
  });
  return withChange(markClosingTotals(lines, rows));
}
