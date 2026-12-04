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

const symbolPattern = (symbol: string) =>
  symbol === 'R' ? RAND : new RegExp(`\\b${escapeRegex(symbol)}\\b`);

/** The first known currency whose code or symbol the text carries. */
export function currencyInText(
  text: string,
  currencies: ReadonlyMap<string, CurrencyInfo>,
): string | null {
  for (const [code, info] of currencies.entries()) {
    if (new RegExp(`\\b${code}\\b`, 'i').test(text) || symbolPattern(info.symbol).test(text)) {
      return code;
    }
  }
  return null;
}
