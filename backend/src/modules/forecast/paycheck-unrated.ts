import type { PaycheckRate } from '../../contracts';

/**
 * A plan that converted anything at no known rate is unknown: it answers no periods, and `rates`
 * names the currencies (a null rate) so the page can ask for one. Never a 1:1 guess (#787).
 */
export const hasUnratedCurrency = (rates: readonly PaycheckRate[]): boolean =>
  rates.some(rate => rate.rate === null);
