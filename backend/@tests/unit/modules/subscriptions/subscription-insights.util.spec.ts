import { SubscriptionFrequency } from '../../../../src/entities/subscription.entity';
import {
  annualCost,
  costPerUse,
  describePriceChange,
  findDuplicateGroups,
  monthlyCost,
  monthlySetAside,
  vendorKey,
} from '../../../../src/modules/subscriptions/subscription-insights.util';

describe('subscription insights', () => {
  it('makes twelve monthly costs add up to the year at every frequency', () => {
    for (const frequency of Object.values(SubscriptionFrequency)) {
      expect(monthlyCost(12, frequency) * 12).toBeCloseTo(annualCost(12, frequency), 10);
    }
    expect(monthlyCost(12, SubscriptionFrequency.WEEKLY)).toBe(52);
  });

  it('describes a price change with its yearly effect, ignoring noise under 5%', () => {
    expect(describePriceChange(10, 10.4, SubscriptionFrequency.MONTHLY)).toBeNull();
    expect(describePriceChange(9.99, 12.99, SubscriptionFrequency.MONTHLY, new Date('2026-06-01'))).toEqual({
      previous: 9.99,
      current: 12.99,
      delta: 3,
      yearlyDelta: 36,
      detectedAt: '2026-06-01T00:00:00.000Z',
    });
    expect(describePriceChange(120, 100, SubscriptionFrequency.ANNUAL)?.yearlyDelta).toBe(-20);
  });

  it.each([
    [SubscriptionFrequency.BIWEEKLY, 520],
    [SubscriptionFrequency.SEMIANNUAL, 40],
  ])('counts a %s plan its own number of times a year', (frequency, yearlyDelta) => {
    expect(describePriceChange(100, 120, frequency)?.yearlyDelta).toBe(yearlyDelta);
  });

  it('computes a cost per use from what was paid since the counter started', () => {
    const since = new Date('2026-01-01');
    const now = new Date('2026-04-01');
    expect(costPerUse({ amount: 12, frequency: SubscriptionFrequency.MONTHLY, usageCount: 0, usageSince: since }, now)).toBeNull();
    expect(costPerUse({ amount: 12, frequency: SubscriptionFrequency.MONTHLY, usageCount: 6, usageSince: since }, now)).toBe(6);
    expect(costPerUse({ amount: 120, frequency: SubscriptionFrequency.ANNUAL, usageCount: 10, usageSince: since }, now)).toBe(3);
  });

  it('spreads the next charge over the months until it is due, the current one counted', () => {
    const clock = { now: new Date(2026, 5, 1) };
    // June, July, August: three months, as the goal plan counts them.
    expect(monthlySetAside({ amount: 120, nextChargeDate: '2026-08-15' } as any, clock)).toBe(40);
    expect(monthlySetAside({ amount: 120, nextChargeDate: new Date(2026, 7, 15) } as any, clock)).toBe(40);
    // No date, no figure: the goal plan has none either.
    expect(monthlySetAside({ amount: 120, nextChargeDate: null } as any, clock)).toBeNull();
    expect(monthlySetAside({ amount: 120, nextChargeDate: '2026-06-10' } as any, clock)).toBe(120);
    // A charge already past leaves the whole amount for this month.
    expect(monthlySetAside({ amount: 120, nextChargeDate: '2026-04-10' } as any, clock)).toBe(120);
    // A linked goal decides: what it still needs, by its own date.
    const goals = new Map([['goal-1', { left: 60, targetDate: '2026-08-15' }]]);
    expect(
      monthlySetAside(
        { amount: 120, nextChargeDate: '2027-08-15', sinkingGoalId: 'goal-1' } as any,
        { ...clock, goals },
      ),
    ).toBe(20);
  });

  it('groups the same service across plans, domains and spellings', () => {
    const groups = findDuplicateGroups([
      { vendorName: 'Netflix Premium', vendorDomain: null, status: 'active' },
      { vendorName: 'NETFLIX', vendorDomain: null, status: 'detected' },
      { vendorName: 'Spotify', vendorDomain: 'www.spotify.com', status: 'active' },
      { vendorName: 'Spotify Family', vendorDomain: 'spotify.com', status: 'active' },
      { vendorName: 'Old thing', vendorDomain: null, status: 'cancelled' },
      { vendorName: 'Old thing', vendorDomain: null, status: 'active' },
    ] as any);
    expect(groups.map(group => [group.key, group.items.length])).toEqual([
      ['name:netflix', 2],
      ['domain:spotify.com', 2],
    ]);
    expect(vendorKey({ vendorName: 'Apple iCloud+ 200GB', vendorDomain: null } as any)).toBe('name:apple icloud');
  });
});
