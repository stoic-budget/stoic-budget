/**
 * Supported codes that are also ordinary words ("Blue pen 2.00", "Try our app", "Sar Café", "Ron 2").
 * In lower or mixed case they count only after an amount with its decimals or after a label.
 * Add a code here when the parser learns one that is also a word.
 */
const ORDINARY_WORDS = new Set(['COP', 'PEN', 'PHP', 'RON', 'SAR', 'TRY']);

/**
 * Whether three letters at `index` are written as a currency code: in capitals ("Total 12.00 EUR",
 * "Currency: EUR"), right after an amount with its decimals ("12.00 eur") or a label ("Currency: eur"),
 * or, unless the code is also an ordinary word, in any case beside a figure ("500 jpy", "usd 45.00",
 * "eur: 12.00"). Not "Try our app", "Blue pen 2.00", nor a quantity or a number before a word
 * ("2 Pen", "Order 4521 Try").
 */
export const writtenAsCode = (text: string, letters: string, index: number): boolean => {
  if (letters === letters.toUpperCase()) {
    return true;
  }
  // A short tail only: the check runs for every three-letter word of a long e-mail.
  const before = text.slice(Math.max(0, index - 16), index);
  if (/\d[.,]\d{2,3}[^\S\n]*$|(?<!\p{L})(?:currency|валюта)[^\S\n]*:?[^\S\n]*$/iu.test(before)) {
    return true;
  }
  if (ORDINARY_WORDS.has(letters.toUpperCase())) {
    return false;
  }
  const after = text.slice(index + letters.length, index + letters.length + 4);
  return /\d[^\S\n]*$/.test(before) || /^:?[^\S\n]*\d/.test(after);
};

/** Three letters standing alone, digits allowed beside them ("90,000.00KZT"). */
export const CODE_LETTERS = /(?<!\p{L})\p{L}{3}(?!\p{L})/gu;
