import { balanceVerdict } from '@/modules/wallets/wallet-balance-check';
import { unknownFromDay } from '@/modules/wallets/wallet-balance-days';
import { planAccount } from '@/modules/forecast/paycheck-data';

describe('balanceVerdict', () => {
  it('compares our balance with the bank when every row has a rate', () => {
    expect(balanceVerdict({ bankBalance: 70, ourBalance: 70, unknown: false, currency: 'EUR' })).toEqual({
      ourBalance: 70,
      difference: 0,
      matches: true,
    });
    expect(balanceVerdict({ bankBalance: 70, ourBalance: 100, unknown: false, currency: 'EUR' })).toEqual({
      ourBalance: 100,
      difference: -30,
      matches: false,
    });
  });

  it('has no figure, no difference and no match while a row has no rate, even if the smaller sum equals the bank', () => {
    expect(balanceVerdict({ bankBalance: 100, ourBalance: 100, unknown: true, currency: 'EUR' })).toEqual({
      ourBalance: null,
      difference: null,
      matches: false,
    });
  });
});

describe('unknownFromDay', () => {
  const dates = ['2026-10-01', '2026-10-02', '2026-10-03'];

  it('keeps every day when no row lacks a rate', () => {
    expect(unknownFromDay([1, 2, 3], dates, null)).toEqual([1, 2, 3]);
  });

  it('is unknown from the first unrated day on, and known before it', () => {
    expect(unknownFromDay([1, 2, 3], dates, '2026-10-02')).toEqual([1, null, null]);
  });
});

describe('planAccount', () => {
  const account = { id: 'a1', name: 'Daily', currency: 'USD', balance: '220.50', unconverted: [] as string[] };

  it('lists the balance of an account whose rows all have a rate', () => {
    expect(planAccount(account, true)).toEqual({
      id: 'a1',
      name: 'Daily',
      currency: 'USD',
      balance: 220.5,
      selected: true,
    });
  });

  it('lists no balance and names the currency while a row has no rate', () => {
    expect(planAccount({ ...account, unconverted: ['XTS'] }, false)).toMatchObject({
      balance: null,
      unconvertedCurrencies: ['XTS'],
      selected: false,
    });
  });
});
