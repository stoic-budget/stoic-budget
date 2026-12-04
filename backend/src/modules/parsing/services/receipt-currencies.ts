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

/** The rand's "R" is a letter too ("Section R"): it counts only beside a figure. */
const symbolPattern = (symbol: string) =>
  symbol === 'R' ? /\bR[ \t]*(?=\d)|\d[ \t]*R\b/ : new RegExp(`\\b${escapeRegex(symbol)}\\b`);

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
