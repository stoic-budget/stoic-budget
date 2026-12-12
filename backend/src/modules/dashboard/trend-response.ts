import { roundToScale } from '../../common/utils/money.util';
import type { DashboardTrendsResponse } from '../../contracts';

type Named = { amount: number };

export interface TrendSums {
  categories: DashboardTrendsResponse['categories'];
  counterparties: DashboardTrendsResponse['counterparties'];
  totals: { income: number; expense: number; rows: number };
  /** Currencies of rows left out of these sums for want of their day's rate. */
  notCountedRates: string[];
}

const rounded = <Row extends Named>(rows: ReadonlyArray<Row>): Row[] =>
  rows.map(row => ({ ...row, amount: roundToScale(row.amount) }));

/**
 * The trends answer. No rate, no figure: with rows left out the totals are null and the days,
 * lists and forecast are empty, since each would read as the whole; `notCountedRates` says why.
 * `forecastLeftOut` also names currencies missing in the history only the forecast reads.
 */
export function trendResponse(
  data: TrendSums,
  dailyTrend: DashboardTrendsResponse['dailyTrend'],
  forecast: DashboardTrendsResponse['forecast'],
  forecastLeftOut: readonly string[],
): DashboardTrendsResponse {
  const unknown = data.notCountedRates.length > 0;
  return {
    dailyTrend: unknown ? [] : dailyTrend,
    forecast: unknown || forecastLeftOut.length > 0 ? [] : forecast,
    categories: unknown ? [] : rounded(data.categories),
    counterparties: unknown ? [] : rounded(data.counterparties),
    sources: {
      statements: {
        income: unknown ? null : roundToScale(data.totals.income),
        expense: unknown ? null : roundToScale(data.totals.expense),
        rows: data.totals.rows,
      },
    },
    notCountedRates: data.notCountedRates,
  };
}
