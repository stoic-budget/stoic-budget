import type { ForecastResponse } from '../../contracts';

/**
 * A projection that added a currency without a rate is not a projection: the balance at any day
 * would be a face-value guess. The figures become null and the curve empty; `missingRates` names
 * the currencies so a rate can be set. Without any, the forecast passes through untouched.
 */
export function unknownWhenUnrated(forecast: ForecastResponse): ForecastResponse {
  if (!forecast.missingRates?.length) return forecast;
  return {
    ...forecast,
    openingBalance: null,
    closingBalance: null,
    totalInflow: null,
    totalOutflow: null,
    totalEveryday: null,
    totalIrregularIncome: null,
    lowestBalance: null,
    shortfallDate: null,
    runwayShortfallDate: null,
    runwayMonths: null,
    runwayChange: null,
    everydayMonthly: null,
    irregularIncomeMonthly: null,
    monthlyIncome: null,
    monthlyExpense: null,
    unscheduledCommitted: null,
    safeToSpend: { ...forecast.safeToSpend, amount: null },
    days: [],
    events: [],
    recurringIncome: [],
  };
}
