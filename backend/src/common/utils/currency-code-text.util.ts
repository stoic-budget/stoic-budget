/**
 * Whether three letters at `index` are written as a currency code: in capitals ("Total 12.00 EUR",
 * "Currency: EUR"), or in any case right after an amount with its decimals ("12.00 eur") or a label ("Currency: eur"). Not
 * "Try our app", "Blue pen", nor a quantity or a number before a word ("2 Pen", "Order 4521 Try").
 */
export const writtenAsCode = (text: string, letters: string, index: number): boolean =>
  letters === letters.toUpperCase() ||
  // A short tail only: the check runs for every three-letter word of a long e-mail.
  /\d[.,]\d{2,3}[^\S\n]*$|(?<!\p{L})(?:currency|валюта)[^\S\n]*:?[^\S\n]*$/iu.test(
    text.slice(Math.max(0, index - 16), index),
  );

/** Three letters standing alone, digits allowed beside them ("90,000.00KZT"). */
export const CODE_LETTERS = /(?<!\p{L})\p{L}{3}(?!\p{L})/gu;
