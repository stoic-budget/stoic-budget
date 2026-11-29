import {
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
