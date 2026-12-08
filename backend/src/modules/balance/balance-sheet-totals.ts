import { roundToCurrency } from '../../common/utils/money.util';
import { rated } from '../../contracts/money/rated';
import type { CurrencyConverter } from '../exchange-rates/currency-converter';

type Section = { amount: number };

/**
 * The sheet's two sides and what is left between them. No rate, no total: a currency left out of
 * any account makes every total of the sheet a dash, and a sheet with no total cannot be told out
 * of balance.
 */
export function sheetTotals<S extends Section>(
  assets: S[],
  liabilities: S[],
  converter: Pick<CurrencyConverter, 'missing' | 'missingFrom'>,
  leftOutRates: ReadonlySet<string>,
  currency: string,
) {
  const sum = (sections: S[]) =>
    roundToCurrency(
      sections.reduce((acc, item) => acc + item.amount, 0),
      currency,
    );
  const assetsTotal = sum(assets);
  const liabilitiesTotal = sum(liabilities);
  const difference = roundToCurrency(assetsTotal - liabilitiesTotal, currency);
  const { known, unrated } = rated(converter.missingFrom, [...leftOutRates]);
  return {
    assets: { total: known(assetsTotal), sections: assets },
    liabilities: { total: known(liabilitiesTotal), sections: liabilities },
    difference: known(difference),
    isBalanced: unrated || Math.abs(difference) < 0.01,
    missingRates: [...new Set([...converter.missing, ...leftOutRates])].sort(),
  };
}
