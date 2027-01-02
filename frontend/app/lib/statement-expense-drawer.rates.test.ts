import { describe, expect, it } from 'vitest';
import { ratesInForceOn, type TaxRateOption } from './statement-expense-drawer';

const rate = (id: string, fields: Partial<TaxRateOption>): TaxRateOption => ({
  id,
  name: id,
  rate: 19,
  isDefault: false,
  isEnabled: true,
  ...fields,
});

describe('ratesInForceOn (#2176)', () => {
  const DAY = '2026-12-29';
  const rates = [
    rate('starts-today', { validFrom: DAY, validTo: null }),
    rate('ends-today', { validFrom: '2020-01-01', validTo: DAY }),
    rate('ended-yesterday', { validFrom: '2020-01-01', validTo: '2026-12-28' }),
    rate('starts-tomorrow', { validFrom: '2026-12-30', validTo: null }),
    rate('switched-off', { validFrom: '2020-01-01', validTo: null, isEnabled: false }),
    rate('no-dates', {}),
  ];

  it('keeps the enabled rates whose days include the given one, both ends included', () => {
    expect(ratesInForceOn(rates, DAY).map(item => item.id)).toEqual([
      'starts-today',
      'ends-today',
      'no-dates',
    ]);
  });
});
