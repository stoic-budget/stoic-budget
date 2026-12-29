/** The lines of a shop receipt that are not simply "name price". */

const QUANTITY = '\\d+(?:[.,]\\d{1,3})?';
const UNIT = '(?:\\s?(?:stk|stück|st|pcs|szt|kg|g|l|lb|шт|кг)\\.?)?';
const TIMES = '\\s*[x×х*@]\\s*';
const MARK = '(?:[$€£₽₴₪][ \\t]?)?';
const PRICE = `${MARK}\\d+[.,]\\d{2}`;
const PER_UNIT = '(?:\\s?(?:EUR|USD|GBP|PLN|zł|€))?(?:\\s?/\\s?(?:kg|lb|l|кг|szt|шт))?';
/** The letter or star a register prints after a price to mark its tax rate. */
export const TAX_FLAG = '(?:\\s?[A-HNTXАБВГ](?!\\p{L})(?:\\s?\\*)?|\\s?\\*)';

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

const DISCOUNT_WORD =
  /(?<!\p{L})(?:rabatt?|preisvorteil|opust|discount|coupon|savings?|korting|sleva|zľava|descuento|remise|sconto|скидка|знижка|הנחה)(?!\p{L})/iu;
const NEGATIVE = new RegExp(
  `(?:(?<![\\p{L}\\d])[-−]\\s?${MARK}(\\d+[.,]\\d{2})|(\\d+[.,]\\d{2})\\s?[-−])${TAX_FLAG}?$`,
  'u',
);

// Sums of the lines above, tax and rounding: printed like an item, but nothing bought.
const NOT_AN_ITEM =
  /^(?:sub\s*-?\s*tota+l|zwischensumme|подитог|промежуточный|afronding|rounding|rundung|zaokr|округление|sprzeda\p{L}*|opust\p{L}*\s+łącznie|(?:sales\s+)?tax(?!\p{L})|vat(?!\p{L})|gst(?!\p{L})|mwst|ptu(?!\p{L})|btw(?!\p{L})|пдв(?!\p{L}))/iu;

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
 * What a line with a minus sign takes off: the amount when the line says it is
 * a discount, 0 for any other negative line (a returned deposit, a credit),
 * which is not something bought either. Undefined for a line without a minus.
 */
export const negativeLine = (line: string): number | undefined => {
  const match = line.match(NEGATIVE);
  if (!match) {
    return undefined;
  }
  return DISCOUNT_WORD.test(line) ? Number((match[1] ?? match[2]).replace(',', '.')) : 0;
};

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
