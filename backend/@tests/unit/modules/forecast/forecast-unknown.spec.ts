import { describe, expect, it } from 'vitest';
import type { ForecastResponse } from '../../../../src/contracts';
import { unknownWhenUnrated } from '../../../../src/modules/forecast/forecast-unknown';

const forecast = (extra: Partial<ForecastResponse> = {}): ForecastResponse => ({
  currency: 'EUR',
  profile: 'home',
  horizonDays: 90,
  openingBalance: 100,
  closingBalance: 80,
  totalInflow: 10,
  totalOutflow: 30,
  totalEveryday: 5,
  totalIrregularIncome: 0,
  days: [
    { date: '2026-12-08', inflow: 0, outflow: 0, everyday: 0, irregularIncome: 0, balance: 100 },
  ],
  events: [],
  lowestBalance: 60,
  lowestBalanceDate: '2026-12-20',
  shortfallDate: '2026-12-21',
  runwayShortfallDate: '2026-12-21',
  safeToSpend: { amount: 40, untilDate: '2026-12-30', nextIncomeDate: null },
  runwayMonths: 4,
  runwayChange: -20,
  runwayDays: 30,
  everydayMonthly: 5,
  irregularIncomeMonthly: 0,
  monthlyIncome: 10,
  monthlyExpense: 20,
  monthsObserved: 6,
  caveats: [],
  recurringIncome: [],
  unscheduledCommitted: 3,
  ...extra,
});

describe('unknownWhenUnrated', () => {
  it('leaves a forecast whose currencies all had a rate untouched', () => {
    const whole = forecast();
    expect(unknownWhenUnrated(whole)).toBe(whole);
  });

  it('turns every figure into null and empties the curve when a currency had no rate', () => {
    const result = unknownWhenUnrated(forecast({ missingRates: ['XTS'] }));

    expect(result.missingRates).toEqual(['XTS']);
    expect(result.closingBalance).toBeNull();
    expect(result.lowestBalance).toBeNull();
    expect(result.safeToSpend.amount).toBeNull();
    expect(result.shortfallDate).toBeNull();
    expect(result.runwayShortfallDate).toBeNull();
    expect(result.runwayMonths).toBeNull();
    expect(result.days).toEqual([]);
    expect(result.events).toEqual([]);
  });
});
