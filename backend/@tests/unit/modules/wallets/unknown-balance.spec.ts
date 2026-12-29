import { balanceVerdict, reconciliationsFrom } from '@/modules/wallets/wallet-balance-check';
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

describe('reconciliationsFrom', () => {
  const STATEMENT_DAY = '2026-11-30';
  const reconcile = (currency: string, booked: number, statementEnd: number) => {
    const wallet = { id: 'w1', currency, initialBalance: booked } as never;
    const statement = {
      id: 's1',
      walletId: 'w1',
      statementDateTo: STATEMENT_DAY,
      balanceEnd: statementEnd,
    } as never;
    return reconciliationsFrom([statement], [wallet], new Map([['w1', { days: [] } as never]])).get('w1');
  };

  it('never calls a statement a cent off a match, whatever the size of the balance, as Check balance does not (#2082)', () => {
    for (const booked of [8, 100, 1000]) {
      const statementEnd = booked + 0.01;
      expect(reconcile('USD', booked, statementEnd)?.matches).toBe(false);
      expect(balanceVerdict({ bankBalance: statementEnd, ourBalance: booked, unknown: false, currency: 'USD' }).matches).toBe(false);
    }
    expect(reconcile('USD', 1000, 1000)?.matches).toBe(true);
  });

  it('judges a three-decimal currency to the fils (#2082)', () => {
    expect(reconcile('KWD', 20, 20.006)?.matches).toBe(false);
    expect(reconcile('KWD', 20, 20)?.matches).toBe(true);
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
