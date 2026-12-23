/**
 * Whether three letters at `index` are written as a currency code: in capitals ("Total 12.00 EUR",
 * "Currency: EUR"), or in any case right after a figure ("12.00 eur"). Not "Try our app", "Blue pen".
 */
export const writtenAsCode = (text: string, letters: string, index: number): boolean =>
  letters === letters.toUpperCase() || /\d[^\S\n]*$/.test(text.slice(0, index));

/** Three letters standing alone, digits allowed beside them ("90,000.00KZT"). */
export const CODE_LETTERS = /(?<!\p{L})\p{L}{3}(?!\p{L})/gu;
