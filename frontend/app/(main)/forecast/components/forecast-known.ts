import type { ForecastResponse } from '@/app/lib/contracts';

/** A forecast whose figures are numbers: no currency in it lacked a rate. */
export type KnownForecast = ForecastResponse & {
  openingBalance: number;
  closingBalance: number;
  lowestBalance: number;
  runwayChange: number;
  everydayMonthly: number;
  irregularIncomeMonthly: number;
  unscheduledCommitted: number;
  safeToSpend: { amount: number };
};

export function isKnownForecast(forecast: ForecastResponse): forecast is KnownForecast {
  return !forecast.missingRates?.length && forecast.closingBalance !== null;
}
