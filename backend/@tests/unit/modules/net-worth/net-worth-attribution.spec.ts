import { describe, expect, it } from 'vitest';
import { type BalanceAccount, BalanceAccountType } from '../../../../src/entities';
import { CASH_ACCOUNT_CODE } from '../../../../src/modules/balance/balance.service';
import type { CurrencyConverter } from '../../../../src/modules/exchange-rates/currency-converter';
import { buildAttribution } from '../../../../src/modules/net-worth/net-worth-attribution';

const cash = {
  id: 'cash',
  code: CASH_ACCOUNT_CODE,
  name: 'Cash',
  accountType: BalanceAccountType.ASSET,
} as BalanceAccount;
// 1 EUR = 2 of the page's currency, 1 USD = 1, on every day.
const converter = {
  convert: (amount: number, code: string) => amount * (code === 'EUR' ? 2 : 1),
  hasRate: () => true,
  missingFrom: [],
  withOwnGaps() {
    return this;
  },
} as unknown as CurrencyConverter;

describe('buildAttribution and balance adjustments', () => {
  it('names an adjustment apart from money even in a currency the line no longer holds', () => {
    // The account was USD when the −300 adjustment was booked, then switched to EUR: the line
    // holds the account in EUR (the −300 USD as −150 EUR), the row is still USD.
    const from = '2026-11-01';
    const result = buildAttribution({
      contributions: new Map(),
      adjustments: new Map([[CASH_ACCOUNT_CODE, new Map([['USD', -300]])]]),
      leaves: [cash],
      nativeAt: (_leaf, date) => new Map([['EUR', date === from ? 1000 : 850]]),
      converter,
      from,
      to: '2026-12-01',
      change: -300,
      valueAt: () => 1,
    });

    expect(Object.fromEntries(result.byKind.map(row => [row.kind, row.amount]))).toEqual({
      adjustment: -300,
    });
  });
});
