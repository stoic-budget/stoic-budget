/** The lines of a shop receipt that are not simply "name price". */

const QUANTITY = '\\d+(?:[.,]\\d{1,3})?';
const UNIT = '(?:\\s?(?:stk|stück|st|pcs|szt|kg|g|l|lb|шт|кг)\\.?)?';
const TIMES = '\\s*[x×х*@]\\s*';
const MARK = '(?:[$€£₽₴₪][ \\t]?)?';
const PRICE = `${MARK}\\d+[.,]\\d{2}`;
const PER_UNIT = '(?:\\s?(?:EUR|USD|GBP|PLN|zł|€))?(?:\\s?/\\s?(?:kg|lb|l|кг|szt|шт))?';
/** The letter or star a register prints after a price to mark its tax rate. */
export const TAX_FLAG = '(?:\\s?[A-HNTXАБВГ](?!\\p{L})(?:\\s?\\*)?|\\s?\\*)';

const PRICE_ONLY = new RegExp(`^${PRICE}${TAX_FLAG}$`, 'u');
const TIMES_PRICE = `${QUANTITY}${UNIT}${TIMES}${PRICE}${PER_UNIT}`;

/** "2 x 0,49", "1,254 kg x 1,49 EUR/kg": says how the item above was priced. */
const QUANTITY_ONLY = new RegExp(`^${TIMES_PRICE}${TAX_FLAG}?$`, 'iu');
/** "2 x2,93 5,86C": the same with the line's total, under a name that has no price. */
const QUANTITY_AND_TOTAL = new RegExp(`^${TIMES_PRICE}\\s*=?\\s+(${PRICE})${TAX_FLAG}?$`, 'iu');
/** The same quantity written after the name: "Kohl 1.250 x 180.00 =". */
const QUANTITY_TAIL = new RegExp(`\\s+${TIMES_PRICE}\\s*=?$`, 'iu');
/** A quantity and unit price in columns of their own: "Bread 2 3.50". */
const COLUMNS_TAIL = new RegExp(`\\s+(${QUANTITY})${UNIT}\\s+(\\d+[.,]\\d{2})$`, 'iu');
// Russian registers print the rate between the name and "*144.00", or on a line of their own.
const VAT_COLUMN = /(?:^|\s+)(?:НДС|ПДВ)\s*\d{1,2}(?:[.,]\d+)?\s*%(?=\s*[*=≡]\s?\d)/iu;

// A coupon or voucher is for the whole purchase, so it is not among these.
const DISCOUNT_WORD =
  /(?<!\p{L})(?:rabatt?e?|aktion|bonus|preisvorteil|opust|discount|savings?|korting|sleva|zľava|descuento|remise|sconto|скидка|знижка|הנחה)(?!\p{L})/iu;
const SIGN_MARK = `(?:(?:EUR|USD|GBP|PLN)[ \\t]?)?${MARK}`;
// Money off that is no discount on one item.
const DEDUCTION_WORD =
  /(?<!\p{L})(?:leergut|pfand|coupon|voucher|gutschein|void|storno)(?!\p{L})/iu;
const FIGURE = '((?:\\d{1,3}(?:[.,\\u00a0 ]\\d{3})+|\\d+)[.,]\\d{2})';
const AFTER = `(?:\\s?(?:EUR|USD|GBP|PLN|zł|€|\\$|£))?${TAX_FLAG}?$`;
// A minus touching the figure; with a space it is a dash ("Add-on - 5.00") unless a discount.
const MINUS_SIGN = new RegExp(
  `(?:(?<![\\p{L}\\d])[-−]${SIGN_MARK}${FIGURE}|${FIGURE}[-−])${AFTER}`,
  'u',
);
const SPACED_MINUS = new RegExp(`[-−]\\s?${SIGN_MARK}${FIGURE}${AFTER}`, 'u');

// A tax line goes on with its rate or figure; "Tax preparation" is a service.
const TAX_WORD = '(?:sales\\s+)?(?:tax|vat|gst|mwst|ptu|btw|пдв)(?!\\p{L})';
const TAX_GOES_ON =
  '(?:\\s+(?:(?:[a-z]{1,2}|EUR|USD|amount|included|incl\\.?|inkl\\.?|enthalten)(?!\\p{L})))*\\s*[:=%(\\d$€£.]';
// Cash handed over and given back.
const PAID = '(?:cash(?:\\s+(?:tender|change))?|change(?:\\s+due)?)\\s*[:$€£]?\\s*\\d';
const SAVED = '(?:you\\s+saved|sie\\s+sparen|ihre\\s+ersparnis|gespart)';
// How it was paid, printed under the total.
const TENDER =
  '(?:kartenzahlung|gegeben|karte|karta|got[oó]wka|contant|visa|mastercard|maestro|наличными|картой|безналичными|готівка|решта|сдача)\\s*[:*=$€£]?\\s*\\d';
// A row of the tax table: "A= 7,0% 46,73". "H 3,5% Milch" is milk.
const TAX_ROW =
  '[A-H](?:\\s*=\\s*\\d{1,2}(?:[.,]\\d+)?\\s*%|\\s*\\d{1,2}(?:[.,]\\d+)?\\s*%(?!\\s*\\p{L}))';
// What heads an order or says it was paid.
const HEADING =
  '(?:(?:order|invoice|bestellung|rechnung|заказ)\\s*(?:no\\.?|nr\\.?|#|№)?\\s*\\d{3,}(?=(?:\\s*[$€£])?\\s*[\\d.,]*\\s*€?$)|you\\s+paid)';
// Sums of the lines above, tax, rounding and payment: printed like an item, but nothing bought.
const NOT_AN_ITEM = new RegExp(
  `^(?:sub\\s*-?\\s*tota+l|zwischensumme|подитог|промежуточный|afronding|rounding|rundung|zaokr|округление|sprzeda\\p{L}*|opust\\p{L}*\\s+\\p{L}?[aą]cznie|${TAX_WORD}${TAX_GOES_ON}|${PAID}|${SAVED}|${TENDER}|${TAX_ROW}|${HEADING})`,
  'iu',
);

const TAX_PATTERNS = [
  /tax[:\s]+(\d+[\s,.]?\d*)/i,
  /vat[:\s]+(\d+[\s,.]?\d*)/i,
  /НДС[:\s]+(\d+[\s,.]?\d*)/i,
  /налог[:\s]+(\d+[\s,.]?\d*)/i,
];

/** A line that states a tax and its figure. */
export const isTaxLine = (line: string): boolean => TAX_PATTERNS.some(tax => tax.test(line));

/**
 * The line without its VAT column. A price left alone on its line takes the
 * name printed above it.
 */
export const withoutVatColumn = (line: string, nameAbove: string | undefined): string => {
  const rest = line.replace(VAT_COLUMN, '').trim();
  return rest !== line && !/\p{L}/u.test(rest) && nameAbove ? `${nameAbove} ${rest}` : rest;
};

export const isNotAnItemLine = (line: string): boolean => NOT_AN_ITEM.test(line);

export const isQuantityLine = (line: string): boolean => QUANTITY_ONLY.test(line);

export const quantityLineTotal = (line: string): string | undefined =>
  line.match(QUANTITY_AND_TOTAL)?.[1];

/**
 * What a line with a minus sign takes off the item above: the amount when the
 * line is a discount, 0 for any other negative line (a returned deposit, a
 * voucher), which no one item can answer for. Null for a figure of zero, which
 * takes nothing off; undefined without a minus.
 */
export const negativeLine = (line: string): number | null | undefined => {
  const discount = DISCOUNT_WORD.test(line);
  const deduction = discount || DEDUCTION_WORD.test(line);
  const match = line.match(MINUS_SIGN) ?? (deduction ? line.match(SPACED_MINUS) : null);
  if (!match) {
    // Whole and three-decimal figures are not subtracted, and never listed either.
    return deduction && /(?<!\S)[-−]\s?(?:\p{Sc}\s?)?\d[\d.,]*(?:\s?\p{Lu}{3})?$/u.test(line)
      ? 0
      : undefined;
  }
  const figure = match[1] ?? match[2];
  if (!/[1-9]/.test(figure)) {
    return null;
  }
  const whole = figure.slice(0, -3).replace(/\D/g, '');
  return discount ? Number(`${whole}.${figure.slice(-2)}`) : 0;
};

/**
 * A total worded as an order summary or invoice heading words it, which can
 * stand above the items. A register's total ends its list.
 */
export const isHeadingTotal = (line: string): boolean =>
  /(?:order\s+total|(?:amount|balance|total)\s+due|amount\s+(?:charged|paid))/i.test(line);

/** "Bar 50,00" under the total is the cash handed over, above it a product. */
export const isCashLine = (line: string): boolean => /^bar\s*[:*=€]?\s*\d/i.test(line);

// "30.00", "$1,200.00", "30.00 USD" at the end of a line.
const LAST_AMOUNT =
  /\s\p{Sc}?(\d{1,3}(?:[ .,]\d{3})+|\d+)[.,](\d{2})(?:\s?(?:\p{Sc}|\p{Lu}{3}|zł))?$/u;

/**
 * Whether two or more priced lines here come to the total. One line equal to it
 * above the total is then a heading such as "Payment to Acme $30.00".
 */
export const comeTo = (lines: string[], total: number): boolean => {
  const figures = lines
    .filter(line => !NOT_AN_ITEM.test(line) && !/total|summe|итог|suma/i.test(line))
    .map(line => line.match(LAST_AMOUNT))
    .flatMap(found => (found ? [Number(`${found[1].replace(/\D/g, '')}.${found[2]}`)] : []));
  return figures.length > 1 && Math.abs(figures.reduce((a, b) => a + b, 0) - total) < 0.005;
};

/** A price and its tax letter alone on a line, the name being the line above. */
export const isPriceOnly = (line: string): boolean => PRICE_ONLY.test(line);

/** The name without the columns a register prints between it and the price. */
export const itemName = (description: string, amount: number): string => {
  const name = description.replace(QUANTITY_TAIL, '');
  // A barcode after the name, with the tax letters around it.
  const uncoded = name.replace(/\s+[^\p{L}\d\s]?\s*\p{L}?\s*\d{8,}$/u, '');
  const columns = uncoded.match(COLUMNS_TAIL);
  const figure = (value: string) => Number(value.replace(',', '.'));
  // Only when the two figures make the price: "Cable 2 1.50" alone is a name.
  const priced = columns && Math.abs(figure(columns[1]) * figure(columns[2]) - amount) < 0.011;
  return (priced ? uncoded.slice(0, columns.index) : uncoded).trim();
};

/**
 * Where the list of items ends: the first total line that states the
 * document's total, since payment, change and tax tables follow it. A running
 * subtotal in the middle of the list states another figure and ends nothing.
 */
export const findTotalLine = (
  lines: string[],
  totalAmount: number | undefined,
  isTotal: (line: string) => boolean,
): { index: number; hasDecimals: boolean } | undefined => {
  if (!totalAmount) {
    return undefined;
  }
  for (const [index, line] of lines.entries()) {
    if (!isTotal(line)) {
      continue;
    }
    for (const [figure] of line.matchAll(/\d+(?:[  .,']\d{3})*(?:[.,]\d{1,2})?(?!\d)/g)) {
      const decimals = /[.,]\d{1,2}$/.test(figure);
      const whole = figure.replace(/[.,]\d{1,2}$/, '').replace(/\D/g, '');
      const value = Number(decimals ? `${whole}.${figure.split(/[.,]/).pop()}` : whole);
      if (Math.abs(value - totalAmount) < 0.005) {
        return { index, hasDecimals: decimals };
      }
    }
  }
  return undefined;
};
