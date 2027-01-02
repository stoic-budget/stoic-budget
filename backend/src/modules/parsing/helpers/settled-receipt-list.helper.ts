import { minorUnitsOf } from '../../../contracts/common/currency-minor-units';
import type { LineItem } from '../interfaces/parsed-document.interface';
import type { ReceiptLines } from '../receipt-lines/receipt-lines';
import { isContested } from './contested-total.helper';

/** What is worth storing of the list read off a photo. */
export type SettledList = { total?: number; currency?: string; items: LineItem[] };

/** What the words of the receipt say it comes to, found apart from the list. */
type InWords = { amount: number; currency?: string } | undefined;

/**
 * The total, its currency and the draft lines worth storing for a photographed receipt. An unsure
 * total is left out: a wrong one is worse than an empty one. The list's total counts when the words
 * say the same, or when the goods add up to it, it is printed with cents and the currency it is in
 * is plain. Adding up alone does not prove the size of the figures: "5,000" yen read as 5.00 and
 * "7 209" tenge read as 209 shrink every line alike.
 *
 * `currencyIn` names the currency a piece of text states. Without a list there is nothing to settle.
 */
export function settledList(
  lines: ReceiptLines | undefined,
  text: string,
  inWords: InWords,
  currencyIn: (text: string) => string | undefined,
): SettledList | undefined {
  if (!lines) {
    return undefined;
  }
  const currency = inWords?.currency || currencyIn(text);
  const total = lines.total ?? undefined;
  const words = inWords?.amount;
  const contested = (amount: number, agreed: boolean, own: string | undefined) =>
    isContested(text, amount, agreed, row => [undefined, own].includes(currencyIn(row)));
  if (total !== undefined && total === words) {
    if (contested(total, true, currency)) {
      return { currency, items: itemsOf(lines) };
    }
    // "45.500" rupiah read as 45.50 by both: nothing printed says it is that small.
    if (minorUnitsOf(currency) < 3 && printsThousands(text, total)) {
      return { currency, items: [] };
    }
    return { total, currency, items: itemsOf(lines) };
  }
  const resized =
    total !== undefined && words !== undefined && resize(lines, total, words, currency);
  if (resized) {
    return contested(resized.total, true, currency)
      ? { currency, items: resized.items }
      : { ...resized, currency };
  }
  const printed = total === undefined ? undefined : rowsWithCents(text, total);
  const sized = printed
    ? printed.length > 0
    : lines.items.some(({ amount }) => rowsWithCents(text, amount).length > 0);
  // In a currency with three decimals (KWD, BHD) the list takes "1.255" for a thousand and more.
  if (!sized || minorUnitsOf(currency) > 2) {
    return { currency, items: [] };
  }
  const own = printed && lines.outcome === 'checked' && currencyOfTotal(printed, text, currencyIn);
  return own && total !== undefined && !contested(total, false, own.currency)
    ? { total, currency: own.currency, items: itemsOf(lines) }
    : { currency, items: itemsOf(lines) };
}

/** The same printed figure read at two sizes by the list and the words: which one it is. */
function resize(
  lines: ReceiptLines,
  total: number,
  words: number,
  currency: string | undefined,
): { total: number; items: LineItem[] } | undefined {
  const sure = lines.outcome === 'checked';
  const threeDecimals = minorUnitsOf(currency) > 2;
  // "3.600" dinars taken for 3600, and "5,000" yen taken for 5.00.
  if (currency && total === Math.round(words * 1000) && threeDecimals) {
    return { total: words, items: sure ? itemsOf(lines, amount => amount / 1000) : [] };
  }
  if (currency && words === Math.round(total * 1000) && !threeDecimals) {
    return {
      total: words,
      items: sure ? itemsOf(lines, amount => Math.round(amount * 1000)) : [],
    };
  }
  // "7 209" cut to 209: the lines may be cut too, each by its own thousands.
  const cut = Math.round((words - total) * 100);
  return total < 1000 && cut > 0 && cut % 100_000 === 0 ? { total: words, items: [] } : undefined;
}

/** The rows that print the amount with two decimals, as a figure of its own. */
function rowsWithCents(text: string, amount: number): string[] {
  const [whole, cents] = Math.abs(amount).toFixed(2).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, "[ .,'’]?");
  // A digit and a space before it may be its thousands.
  const figure = new RegExp(`(?<![\\d.,'’]|\\d )${grouped}\\s?[.,]\\s?${cents}(?![.,]?\\d)`);
  return text.split('\n').filter(row => figure.test(row));
}

/** Whether the amount is printed only as a whole figure in thousands that ends in a zero. */
function printsThousands(text: string, amount: number): boolean {
  const [whole, cents] = Math.abs(amount).toFixed(2).split('.');
  const figure = new RegExp(`(?<![\\d.,'’])${whole}[.,]${cents}0(?![.,]?\\d)`);
  return figure.test(text) && rowsWithCents(text, amount).length === 0;
}

/** The currency of the total's own rows, or the receipt's when it names only one. */
function currencyOfTotal(
  rows: string[],
  text: string,
  currencyIn: (text: string) => string | undefined,
): { currency?: string } | undefined {
  const named = (list: string[]) => [
    ...new Set(list.map(currencyIn).filter((currency): currency is string => Boolean(currency))),
  ];
  const [own] = [named(rows), named(text.split('\n'))].filter(list => list.length > 0);
  return own === undefined || own.length === 1 ? { currency: own?.[0] } : undefined;
}

const itemsOf = (lines: ReceiptLines, size = (amount: number) => amount): LineItem[] =>
  lines.items.map(({ name, amount }) => ({ description: name, amount: size(amount) }));
