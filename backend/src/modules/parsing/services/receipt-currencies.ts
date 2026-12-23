import { CODE_LETTERS, writtenAsCode } from '../../../common/utils/currency-code-text.util';
import type { CurrencyInfo } from './universal-amount-parser.service';

/** Currencies with three decimals, printed by their code: "KWD 12.345". */
export const THREE_DECIMAL_CURRENCIES: Array<[string, CurrencyInfo]> = [
  'BHD',
  'JOD',
  'KWD',
  'OMR',
  'TND',
].map(code => [
  code,
  { code, symbol: code, symbolPosition: 'before', decimalSeparator: '.', thousandsSeparator: ',' },
]);

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The rand's "R" is a letter too ("Section R", a tyre's "R16", a "4R" print):
 * it counts only beside a figure with two decimals, or spaced before a figure.
 */
const RAND = /\bR(?:\d{1,3}(?:[ ,.]\d{3})+|\d+)[.,]\d{2}(?!\d)|\bR[ \t]+\d|\d[.,]\d{2}[ \t]*R\b/;

/**
 * A symbol with letters in it ("Ft", "kr", "R$") counts only next to a figure:
 * "Ft. Lauderdale" is a place, "Mr. Br" a name.
 */
const symbolPattern = (symbol: string) => {
  if (symbol === 'R') {
    return RAND;
  }
  const escaped = escapeRegex(symbol);
  return /\p{L}/u.test(symbol)
    ? new RegExp(`\\d[^\\S\\n]*${escaped}(?!\\p{L})|(?<!\\p{L})${escaped}:?[^\\S\\n]*\\d`, 'u')
    : new RegExp(`\\b${escaped}\\b`);
};

/** The first known currency whose code or symbol the text carries. */
export function currencyInText(
  text: string,
  currencies: ReadonlyMap<string, CurrencyInfo>,
): string | null {
  const codes = new Set<string>();
  for (const match of text.matchAll(CODE_LETTERS)) {
    if (writtenAsCode(text, match[0], match.index)) {
      codes.add(match[0].toUpperCase());
    }
  }
  for (const [code, info] of currencies.entries()) {
    if (codes.has(code) || symbolPattern(info.symbol).test(text)) {
      return code;
    }
  }
  return null;
}
