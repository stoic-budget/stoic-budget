import type { NetWorthDenominated, NetWorthPoint } from '../../contracts';
import type { InvestmentMetal } from '../../entities/investment-holding.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../exchange-rates/rate-lookup';
import { round2, round4 } from './net-worth-math';

/**
 * The series in troy ounces of a metal, each point at the spot price of its
 * own day. A day without a quote has no honest answer, so it is left out
 * rather than filled with today's price; with no quotes at all there is no
 * denominated view. An unknown day stays unknown in ounces too.
 */
export async function denominate(
  exchangeRates: ExchangeRatesService,
  workspaceId: string,
  metal: InvestmentMetal,
  currency: string,
  series: NetWorthPoint[],
): Promise<NetWorthDenominated | null> {
  const points: NetWorthPoint[] = [];
  for (const point of series) {
    const rate = await rateOrNull(exchangeRates, metal, currency, workspaceId, point.date);
    if (rate === null || !(rate > 0)) continue;
    const ounces = (value: number | null) => (value === null ? null : round4(value / rate));
    points.push({
      date: point.date,
      value: ounces(point.value),
      assets: ounces(point.assets),
      liabilities: ounces(point.liabilities),
    });
  }
  if (points.length === 0) return null;
  const current = points[points.length - 1].value;
  const previous = points[0].value;
  const change = current === null || previous === null ? null : round4(current - previous);
  return {
    metal,
    unit: 'ozt',
    current,
    previous,
    change,
    changePercent:
      change !== null && previous !== null && previous > 0
        ? round2((change / previous) * 100)
        : null,
    series: points,
  };
}
