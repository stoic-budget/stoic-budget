import { roundToDecimals } from './money.util';
import { isRegisterTotal, NUMBER_PATTERN, withoutDatesAndIds } from './receipt-figures.util';
import {
  comeTo,
  findTotalLine,
  isCashLine,
  isHeadingTotal,
  isNotAnItemLine,
  isPriceOnly,
  isQuantityLine,
  isTaxLine,
  itemName,
  negativeLine,
  quantityLineTotal,
  TAX_FLAG,
  withoutVatColumn,
} from './receipt-item-lines.util';

const MONTH_DATE_RANGE_REGEX =
  /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2},?\s*\d{4}\s*[-–]\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2}(?:,?\s*\d{4})?\b/i;

const DATE_RANGE_REGEX =
  /\d{4}[-/.]\d{2}[-/.]\d{2}\s*[-–]\s*\d{4}[-/.]\d{2}[-/.]\d{2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\s*[-–]\s*\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/;

const ADDRESS_LIKE_REGEX = /\b[A-Z]{2}\s*\d{5}(?:-\d{4})?\b/;

export const isLikelySentence = (value: string): boolean => {
  const lower = value.toLowerCase();
  const words = lower.split(/\s+/).filter(Boolean);

  if (words.length >= 6) {
    return true;
  }

  if (/^(we|your|thanks?|dear|hello|hi)\b/.test(lower)) {
    return true;
  }

  if (/[.!?]/.test(value) && words.length >= 4) {
    return true;
  }

  return false;
};

export const isDateRangeLike = (value: string): boolean => {
  return DATE_RANGE_REGEX.test(value) || MONTH_DATE_RANGE_REGEX.test(value);
};

export const isAddressLike = (value: string): boolean => {
  if (ADDRESS_LIKE_REGEX.test(value)) {
    return true;
  }

  return /,\s*[A-Z]{2}\b/.test(value) && /\b\d{5}(?:-\d{4})?\b/.test(value);
};

const MAX_MERCHANT_ADDRESS_LENGTH = 300;
const MERCHANT_ADDRESS_SCAN_LINES = 12;

// isAddressLike only knows US "ST 12345" lines, which CIS receipts never carry,
// so street and city markers are matched explicitly. \b is ASCII-only in JS, hence
// the \p{L} guards around Cyrillic words.
const ADDRESS_KEYWORD_REGEX =
  /(?:^|[^\p{L}])(?:адрес|address|г\.|город|ул\.|улица|пр\.|пр-т|просп\.|проспект|мкр\.?|микрорайон|д\.|дом|street|st\.|ave\.?|avenue|road|rd\.|blvd\.?)(?![\p{L}])/iu;
const ADDRESS_LABEL_REGEX = /^(?:адрес|address)\s*:?\s*/iu;
const NON_ADDRESS_LINE_REGEX =
  /(?:^|[^\p{L}])(?:total|итого|tax|vat|ндс|date|дата|amount|сумма|тел|phone)(?![\p{L}])/iu;

export const normalizeMerchantAddress = (value: unknown): string | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }

  const collapsed = value.replace(/\s+/g, ' ').trim();
  return collapsed ? collapsed.slice(0, MAX_MERCHANT_ADDRESS_LENGTH) : undefined;
};

/** Store addresses are printed in the receipt header, so only the top lines are scanned. */
export const extractMerchantAddress = (lines: string[]): string | undefined => {
  for (const rawLine of lines.slice(0, MERCHANT_ADDRESS_SCAN_LINES)) {
    const line = rawLine.trim();
    const hasHouseNumber = /\d/.test(line);
    const looksLikeAddress = ADDRESS_KEYWORD_REGEX.test(line) || isAddressLike(line);
    if (hasHouseNumber && looksLikeAddress && !NON_ADDRESS_LINE_REGEX.test(line)) {
      return normalizeMerchantAddress(line.replace(ADDRESS_LABEL_REGEX, ''));
    }
  }

  return undefined;
};

export const isYearLikeAmount = (amount: number, hasExplicitCurrency: boolean): boolean => {
  if (hasExplicitCurrency) {
    return false;
  }

  return amount >= 1900 && amount <= 2099 && Number.isInteger(Math.round(amount));
};

export const shouldSkipLineItem = (
  description: string,
  amount: number,
  hasExplicitCurrency: boolean,
): boolean => {
  return (
    isLikelySentence(description) ||
    isDateRangeLike(description) ||
    isAddressLike(description) ||
    isYearLikeAmount(amount, hasExplicitCurrency)
  );
};

export const escapeRegex = (value: string): string => {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

export const buildCurrencyTokenPattern = (symbols: string[], currencyCodes: string[]): string => {
  const sortedSymbols = [...symbols]
    .sort((left, right) => right.length - left.length)
    .map(symbol => escapeRegex(symbol));
  const sortedCodes = [...currencyCodes]
    .sort((left, right) => right.length - left.length)
    .map(code => escapeRegex(code));

  return `(?:${[...sortedSymbols, ...sortedCodes].join('|')})`;
};

export const scoreAmountCandidate = (
  amount: number,
  hasTotalKeyword: boolean,
  explicitCurrency: boolean,
  lineIndex: number,
  totalLines: number,
): number => {
  let score = 0;

  if (hasTotalKeyword) {
    score += 100;
  }

  if (explicitCurrency) {
    score += 30;
  }

  const lineWeight = totalLines > 1 ? lineIndex / (totalLines - 1) : 1;
  score += lineWeight * 20;
  score += Math.min(Math.log10(amount + 1) * 5, 20);

  return score;
};

export const extractAmountFragments = (
  line: string,
  includeNumbersWithoutCurrency: boolean,
  currencyTokenPattern: string,
  _numberPattern = NUMBER_PATTERN,
): string[] => {
  const withCurrencyPattern = new RegExp(
    `${currencyTokenPattern}\\s*(?:${NUMBER_PATTERN})|(?:${NUMBER_PATTERN})\\s*${currencyTokenPattern}`,
    'gi',
  );
  const fragments = new Set<string>();

  for (const match of line.matchAll(withCurrencyPattern)) {
    const value = match[0]?.trim();
    if (value) {
      fragments.add(value);
    }
  }

  if (includeNumbersWithoutCurrency) {
    const numberRegex = new RegExp(NUMBER_PATTERN, 'g');
    for (const match of withoutDatesAndIds(line).matchAll(numberRegex)) {
      const value = match[0]?.trim();
      if (value && /\d/.test(value)) {
        fragments.add(value);
      }
    }
  }

  return Array.from(fragments);
};

/** How far the line items may be off the document's figures: rounding, deposits, a tip. */
export const LINE_ITEMS_TOLERANCE = 0.05;

/**
 * Whether line items add up to what the document states: the subtotal, the
 * total, or the total less tax, within {@link LINE_ITEMS_TOLERANCE}. Lines read
 * as "any text ending in a number" also catch page numbers, dates and postcodes;
 * those never sum to the total, so this is what tells real items from them.
 * A document with no figure to compare against cannot confirm anything.
 */
export const lineItemsReconcile = (
  items: Array<{ amount: number }>,
  figures: { totalAmount?: number | null; subtotal?: number | null; tax?: number | null },
): boolean => {
  if (items.length === 0) {
    return false;
  }
  const sum = items.reduce((acc, item) => acc + item.amount, 0);
  const { totalAmount, subtotal, tax } = figures;
  const targets = [
    subtotal,
    totalAmount,
    totalAmount && tax ? totalAmount - tax : undefined,
  ].filter((value): value is number => typeof value === 'number' && value > 0);
  return targets.some(target => Math.abs(sum - target) <= target * LINE_ITEMS_TOLERANCE);
};

export const extractLineItemsFromLines = async (args: {
  lines: string[];
  currencyTokenPattern: string;
  numberPattern: string;
  hasTotalKeyword: (line: string) => boolean;
  isTaxLine?: (line: string) => boolean;
  parseAmountFragment: (fragment: string) => Promise<{ amount: number; currency?: string } | null>;
  extractCurrency: (text: string) => string | undefined;
  skipTaxLines?: boolean;
  /** The document's total, when read: the line that states it ends the list. */
  totalAmount?: number;
}): Promise<Array<{ description: string; amount: number }>> => {
  const lineItems: Array<{ description: string; amount: number }> = [];
  // Printed as a bare whole number: a shop or register number when the total has cents.
  const bare = new Set<object>();
  // A minus line no item answers for: the lines then do not say what was paid.
  let unexplained = false;
  const itemPattern = new RegExp(
    `^(.+?)\\s+(?:[*=]\\s?)?((?:${args.currencyTokenPattern}\\s*)?(?:${args.numberPattern})(?:\\s*(?:${args.currencyTokenPattern}))?)(${TAX_FLAG})?$`,
    'iu',
  );
  const lines = args.lines.map(line => line.replace(/[\s|'’°"]+$/, '').trim()).filter(Boolean);
  const end = findTotalLine(lines, args.totalAmount, args.hasTotalKeyword);
  // A line with a name and no price, waiting for the line that has it.
  let name: string | undefined;
  // Whether the last item is what was printed just above: a discount under it is its own.
  let open = false;

  const add = async (rawName: string, figure: string): Promise<boolean> => {
    const amount = (await args.parseAmountFragment(figure))?.amount;
    const isBare = /^\d+$/.test(figure);
    if (amount === undefined || !Number.isFinite(amount) || amount <= 0) {
      return false;
    }
    const description = itemName(rawName, amount);
    if (!description || description.length >= 200) {
      return false;
    }
    const item = { description, amount };
    lineItems.push(item);
    if (isBare) {
      bare.add(item);
    }
    return true;
  };

  const sum = (items: typeof lineItems) => items.reduce((total, item) => total + item.amount, 0);
  // Under a total with cents a whole number is a table or order number, unless the
  // list needs it to come to the total.
  const priced = () =>
    !end?.hasDecimals || Math.abs(sum(lineItems) - (args.totalAmount ?? 0)) < 0.005
      ? lineItems
      : lineItems.filter(item => !bare.has(item));

  for (const [index, printed] of lines.entries()) {
    const line = withoutVatColumn(printed, name);
    // A register's total ends the list even with nothing read above it: what follows is
    // payment. Another total with nothing above it is a heading; so is an order
    // summary's, while most of the money is still to come.
    if (end && index === end.index && (priced().length > 0 || isRegisterTotal(line))) {
      const total = args.totalAmount ?? 0;
      if (!isHeadingTotal(line) || sum(priced()) >= total / 2) {
        if (priced().length === 1 && sum(priced()) === total && comeTo(lines.slice(index), total)) {
          return [];
        }
        break;
      }
    }

    if (
      args.hasTotalKeyword(line) ||
      isNotAnItemLine(line) ||
      (end && index > end.index && isCashLine(line)) ||
      (args.skipTaxLines && (args.isTaxLine ?? isTaxLine)(line))
    ) {
      name = undefined;
      open = false;
      continue;
    }

    const off = negativeLine(line);
    if (off === null) {
      continue;
    }
    if (off !== undefined) {
      const last = lineItems.at(-1);
      if (open && last && off > 0 && off < last.amount) {
        last.amount = roundToDecimals(last.amount - off, 4);
      } else {
        unexplained = true;
      }
      name = undefined;
      continue;
    }

    if (isQuantityLine(line)) {
      continue;
    }

    const quantityTotal = quantityLineTotal(line);
    if (quantityTotal) {
      // Under an item that already has its price, this only explains it.
      if (name) {
        open = await add(name, quantityTotal);
        name = undefined;
      }
      continue;
    }

    if (name && isPriceOnly(line)) {
      open = await add(name, line.replace(/[^\d.,]+$/, ''));
      name = undefined;
      continue;
    }

    const match = line.match(itemPattern);
    const [, rawName = '', figure = '', flag] = match ?? [];
    // A tax letter is a capital after cents: "2.00 g" and "1,5 L" are sizes.
    const size = flag && (flag !== flag.toUpperCase() || !/[.,]\d{2}(?!\d)/.test(figure));
    // "Water 1,5 L" is a size, not a price with a tax letter.
    // Eight digits in a row are a barcode.
    if (!match || size || /^\d{8,}$/.test(figure)) {
      name = /\p{L}{2}/u.test(line) ? line : undefined;
      open = false;
      continue;
    }

    const description = rawName.trim();
    name = undefined;
    const hasExplicitCurrency = Boolean(args.extractCurrency(figure));
    // A tax letter or a quantity marks a register's line: a long name there is no sentence.
    const printedByRegister = Boolean(flag) || itemName(rawName, 0) !== description;
    const amount = (await args.parseAmountFragment(figure))?.amount ?? 0;
    open =
      !(!printedByRegister && shouldSkipLineItem(description, amount, hasExplicitCurrency)) &&
      (await add(description, figure));
  }

  if (unexplained) {
    return [];
  }
  return priced().length > 0 ? priced() : lineItems;
};
