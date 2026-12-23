import { SubscriptionFrequency } from '../../../../src/entities/subscription.entity';
import {
  chargedInWindow,
  placedSubscriptions,
  withoutSubscriptions,
} from '../../../../src/modules/forecast/forecast-subscriptions';

describe('withoutSubscriptions', () => {
  const GROCER = 2000;
  const history = (parties: Array<{ party: string; monthly: number }>, unnamed = 0) => ({
    monthlyExpense: parties.reduce((sum, party) => sum + party.monthly, 0) + unnamed,
    monthsObserved: 3,
    expenseByParty: parties,
  });
  const plan = (vendor: string, planMonthly: number) => ({
    subscriptionId: `sub:${vendor}`,
    vendor,
    planMonthly,
  });

  it('keeps a party whose name only opens with the vendor name', () => {
    const result = withoutSubscriptions(
      history([{ party: 'ACME Grocer', monthly: GROCER }]),
      [],
      [plan('ACME', 10)],
    );

    expect(result.everydayMonthly).toBe(GROCER);
    expect(result.expenseParties).toEqual([{ party: 'ACME Grocer', monthly: GROCER }]);
  });

  it('takes no more than the plan from a shop that also sells the subscription', () => {
    const result = withoutSubscriptions(
      history([{ party: 'ACME Market', monthly: 800 }]),
      [],
      [plan('ACME Market', 10)],
    );

    expect(result.everydayMonthly).toBe(790);
    expect(result.expenseParties).toEqual([{ party: 'ACME Market', monthly: 790 }]);
  });

  it('takes no more than history holds under the exact name, even below the plan', () => {
    const result = withoutSubscriptions(
      history([
        { party: 'ACME Grocer', monthly: GROCER },
        { party: 'ACME Stream', monthly: 5 },
      ]),
      [],
      [plan('ACME Stream', 10)],
    );

    expect(result.everydayMonthly).toBe(GROCER);
  });

  it("takes the plan's monthly cost for an unlinked subscription its schedule charged in the window", () => {
    const result = withoutSubscriptions(
      history([{ party: 'ACME Grocer', monthly: GROCER }], 500),
      [],
      [{ ...plan('Stream Co', 500), chargedInWindow: true }],
    );

    expect(result.everydayMonthly).toBe(GROCER);
  });

  it('takes nothing for an unlinked subscription its schedule did not charge in the window', () => {
    const result = withoutSubscriptions(
      history([{ party: 'ACME Grocer', monthly: GROCER }]),
      [],
      [{ ...plan('Stream Co', 500), chargedInWindow: false }],
    );

    expect(result.everydayMonthly).toBe(GROCER);
  });

  it('never takes the average below zero', () => {
    const result = withoutSubscriptions(history([], 100), [], [
      { ...plan('Stream Co', 500), chargedInWindow: true },
    ]);

    expect(result.everydayMonthly).toBe(0);
  });

  it('takes only the linked charges from a shop that also sells the subscription', () => {
    const result = withoutSubscriptions(
      history([{ party: 'ACME Market', monthly: 800 }]),
      [{ subscriptionId: 'sub:ACME Market', party: 'ACME Market', amount: 30 }],
      [plan('ACME Market', 10)],
    );

    expect(result.everydayMonthly).toBe(790);
    expect(result.expenseParties).toEqual([{ party: 'ACME Market', monthly: 790 }]);
  });

  it('takes out linked charges from a payee that reads nothing like the vendor', () => {
    const result = withoutSubscriptions(
      history([
        { party: 'ACME Grocer', monthly: GROCER },
        { party: 'PAYPAL *STREAMCO', monthly: 500 },
      ]),
      [{ subscriptionId: 'sub:Stream Co', party: 'PAYPAL *STREAMCO', amount: 1500 }],
      [plan('Stream Co', 500)],
    );

    expect(result.everydayMonthly).toBe(GROCER);
    expect(result.expenseParties).toEqual([{ party: 'ACME Grocer', monthly: GROCER }]);
  });

  it('takes out linked charges that have no party in the history', () => {
    const result = withoutSubscriptions(
      history([{ party: 'ACME Grocer', monthly: GROCER }], 500),
      [{ subscriptionId: 'sub:Stream Co', party: '', amount: 1500 }],
      [plan('Stream Co', 500)],
    );

    expect(result.everydayMonthly).toBe(GROCER);
    expect(result.expenseParties).toEqual([{ party: 'ACME Grocer', monthly: GROCER }]);
  });

  it('ignores linked charges of a subscription the forecast does not place', () => {
    const result = withoutSubscriptions(
      history([{ party: 'ACME Grocer', monthly: GROCER }], 500),
      [{ subscriptionId: 'sub:Old Stream', party: '', amount: 1500 }],
      [plan('Stream Co', 500)],
    );

    expect(result.everydayMonthly).toBe(GROCER + 500);
  });
});

describe('placedSubscriptions', () => {
  it("gives each subscription among the commitments a year of its charges ÷ 12", () => {
    const item = (source: string, sourceId: string, amount: number) => ({
      source,
      sourceId,
      label: 'ACME Stream',
      amount,
    });

    const placed = placedSubscriptions([
      ...Array.from({ length: 12 }, () => item('subscription', 'sub-1', 10)),
      item('subscription', 'sub-2', 120),
      item('payable', 'bill-1', 500),
    ]);

    expect(placed).toEqual([
      { subscriptionId: 'sub-1', vendor: 'ACME Stream', planMonthly: 10 },
      { subscriptionId: 'sub-2', vendor: 'ACME Stream', planMonthly: 10 },
    ]);
  });
});

describe('chargedInWindow', () => {
  // The window: the three full months before November 2026.
  const window = { since: new Date(2026, 7, 1), until: new Date(2026, 9, 31) };
  const longAgo = new Date(2025, 0, 1);
  const schedule = (fields: Partial<Parameters<typeof chargedInWindow>[0]>) => ({
    frequency: SubscriptionFrequency.MONTHLY,
    nextChargeDate: new Date(2026, 10, 5),
    lastChargeDate: null,
    createdAt: longAgo,
    ...fields,
  });

  it('a monthly subscription known for long was charged in the window', () => {
    expect(chargedInWindow(schedule({}), window)).toBe(true);
  });

  it('a subscription added after the window was not', () => {
    expect(chargedInWindow(schedule({ createdAt: new Date(2026, 10, 2) }), window)).toBe(false);
  });

  it('a last charge in the window counts even without a next charge date', () => {
    const row = schedule({ nextChargeDate: null, lastChargeDate: new Date(2026, 8, 5) });

    expect(chargedInWindow(row, window)).toBe(true);
  });

  it('a yearly subscription due after the window and last charged before it was not', () => {
    const row = schedule({
      frequency: SubscriptionFrequency.ANNUAL,
      nextChargeDate: new Date(2027, 3, 10),
    });

    expect(chargedInWindow(row, window)).toBe(false);
  });

  it('a yearly subscription whose charge a year before the next one is in the window was', () => {
    const row = schedule({
      frequency: SubscriptionFrequency.ANNUAL,
      nextChargeDate: new Date(2027, 8, 10),
    });

    expect(chargedInWindow(row, window)).toBe(true);
  });

  it('a plan billed on the 31st, now due on a clamped 30th, was charged on the 31st before it (#1835)', () => {
    // Started and charged on 31 October; the next charge rolled to 30 November.
    const row = schedule({
      billingDay: 31,
      nextChargeDate: new Date(2026, 10, 30),
      createdAt: new Date(2026, 9, 31),
    });

    expect(chargedInWindow(row, window)).toBe(true);
  });

  it('a subscription with no next charge date and no last one was not', () => {
    expect(chargedInWindow(schedule({ nextChargeDate: null }), window)).toBe(false);
  });
});
