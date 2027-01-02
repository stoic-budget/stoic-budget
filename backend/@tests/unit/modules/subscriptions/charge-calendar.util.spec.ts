import { SubscriptionFrequency } from '@/entities/subscription.entity';
import {
  chargeAt,
  countChargesBetween,
  paidAhead,
  paidAheadDays,
  projectMonthlyCharges,
  settledDateOf,
  splitMonthCharges,
} from '@/modules/subscriptions/charge-calendar.util';

const FROM = new Date(2026, 0, 15); // 15 Jan 2026

describe('projectMonthlyCharges', () => {
  it('caps the horizon at ten years however many months are asked for', () => {
    const buckets = projectMonthlyCharges(
      new Date(2026, 0, 20),
      SubscriptionFrequency.MONTHLY,
      FROM,
      1_000_000,
    );
    expect(buckets).toHaveLength(120);
  });

  it('fills every bucket for a monthly subscription', () => {
    const buckets = projectMonthlyCharges(
      new Date(2026, 0, 20),
      SubscriptionFrequency.MONTHLY,
      FROM,
      6,
    );
    expect(buckets).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it('puts an annual subscription in exactly one month', () => {
    const buckets = projectMonthlyCharges(
      new Date(2026, 2, 3),
      SubscriptionFrequency.ANNUAL,
      FROM,
      6,
    );
    expect(buckets).toEqual([0, 0, 1, 0, 0, 0]);
  });

  it('puts a quarterly subscription three months apart', () => {
    const buckets = projectMonthlyCharges(
      new Date(2026, 0, 20),
      SubscriptionFrequency.QUARTERLY,
      FROM,
      6,
    );
    expect(buckets).toEqual([1, 0, 0, 1, 0, 0]);
  });

  it('counts weekly charges per calendar month rather than a 4.33 average', () => {
    // 1 Mar 2026 is a Sunday: March has charges on 1, 8, 15, 22, 29 and
    // April on 5, 12, 19, 26.
    const buckets = projectMonthlyCharges(
      new Date(2026, 2, 1),
      SubscriptionFrequency.WEEKLY,
      new Date(2026, 2, 1),
      2,
    );
    expect(buckets).toEqual([5, 4]);
  });

  it('charges in February for a subscription billed on the 31st', () => {
    // Stepping with Date.setMonth would yield Mar 3 and skip February.
    const buckets = projectMonthlyCharges(
      new Date(2026, 0, 31),
      SubscriptionFrequency.MONTHLY,
      new Date(2026, 0, 1),
      3,
    );
    expect(buckets).toEqual([1, 1, 1]);
  });

  it('rolls a stale charge date forward to the first occurrence in range', () => {
    // Six months before `from`, as if the daily cron had not run.
    const buckets = projectMonthlyCharges(
      new Date(2025, 6, 10),
      SubscriptionFrequency.MONTHLY,
      FROM,
      3,
    );
    expect(buckets).toEqual([1, 1, 1]);
  });

  it('returns zeros when there is no charge date', () => {
    expect(projectMonthlyCharges(null, SubscriptionFrequency.MONTHLY, FROM, 4)).toEqual([
      0, 0, 0, 0,
    ]);
  });

  it('returns zeros when the next charge is beyond the horizon', () => {
    const buckets = projectMonthlyCharges(
      new Date(2027, 5, 1),
      SubscriptionFrequency.ANNUAL,
      FROM,
      6,
    );
    expect(buckets).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe('chargeAt', () => {
  it('clamps the day to the length of the target month', () => {
    const feb = chargeAt(new Date(2026, 0, 31), SubscriptionFrequency.MONTHLY, 1);
    expect(feb.getMonth()).toBe(1);
    expect(feb.getDate()).toBe(28);
  });

  it('keeps the original day once the month is long enough again', () => {
    const mar = chargeAt(new Date(2026, 0, 31), SubscriptionFrequency.MONTHLY, 2);
    expect(mar.getMonth()).toBe(2);
    expect(mar.getDate()).toBe(31);
  });
});

describe('splitMonthCharges', () => {
  const TODAY = new Date(2026, 9, 15); // 15 Oct 2026

  it('counts a charge already rolled forward by the cron as paid', () => {
    // Charged on the 10th; the cron moved the next charge to 10 Nov.
    expect(
      splitMonthCharges(new Date(2026, 10, 10), SubscriptionFrequency.MONTHLY, TODAY),
    ).toEqual({ paid: 1, unpaid: 0 });
  });

  it('counts a charge later this month as unpaid', () => {
    expect(
      splitMonthCharges(new Date(2026, 9, 20), SubscriptionFrequency.MONTHLY, TODAY),
    ).toEqual({ paid: 0, unpaid: 1 });
  });

  it('counts a charge due today as still to come until the day is over (#2104)', () => {
    expect(splitMonthCharges(TODAY, SubscriptionFrequency.MONTHLY, TODAY)).toEqual({
      paid: 0,
      unpaid: 1,
    });
  });

  it('counts a charge from the day before as paid at its price (#1693)', () => {
    // Charged on the 14th, nothing linked: the sweep moved the next charge to 14 Nov.
    expect(
      splitMonthCharges(new Date(2026, 10, 14), SubscriptionFrequency.MONTHLY, TODAY),
    ).toEqual({ paid: 1, unpaid: 0 });
  });

  it('splits weekly charges around today', () => {
    // Fridays in Oct 2026: 2, 9 paid; 16, 23, 30 still to come.
    expect(
      splitMonthCharges(new Date(2026, 9, 16), SubscriptionFrequency.WEEKLY, TODAY),
    ).toEqual({ paid: 2, unpaid: 3 });
  });

  it('leaves out an annual charge billed in another month', () => {
    expect(
      splitMonthCharges(new Date(2027, 2, 3), SubscriptionFrequency.ANNUAL, TODAY),
    ).toEqual({ paid: 0, unpaid: 0 });
  });

  it('catches up a stale next charge from an earlier month', () => {
    expect(
      splitMonthCharges(new Date(2026, 8, 25), SubscriptionFrequency.MONTHLY, TODAY),
    ).toEqual({ paid: 0, unpaid: 1 });
  });

  it('returns nothing without a charge date', () => {
    expect(splitMonthCharges(null, SubscriptionFrequency.MONTHLY, TODAY)).toEqual({
      paid: 0,
      unpaid: 0,
    });
  });

  it('finds the billing-day charge before a next charge clamped to a short month (#1842)', () => {
    // Billed on the 31st: the 31 Mar charge rolled the next one to 30 Apr. A month that starts
    // on the last day runs 31 Mar - 29 Apr and holds the 31 Mar charge, not a 30 Mar one.
    const plan = { frequency: SubscriptionFrequency.MONTHLY, billingDay: 31 };
    const month = { start: new Date(2027, 2, 31), end: new Date(2027, 3, 29) };
    expect(splitMonthCharges(new Date(2027, 3, 30), plan, new Date(2027, 3, 10), month)).toEqual({
      paid: 1,
      unpaid: 0,
    });
  });

  describe('less the charges payments settled', () => {
    // Fridays in Oct 2026: 2, 9 gone by; 16, 23, 30 still to come.
    const weekly = (settled: string[]) =>
      splitMonthCharges(new Date(2026, 9, 16), SubscriptionFrequency.WEEKLY, TODAY, undefined, settled);

    it('leaves out the settled charge itself, gone by or ahead', () => {
      expect(weekly(['2026-10-09'])).toEqual({ paid: 1, unpaid: 3 });
      expect(weekly(['2026-10-16'])).toEqual({ paid: 2, unpaid: 2 });
    });

    it("another month's charge settles none of this month's", () => {
      expect(weekly(['2026-09-25', '2026-11-06'])).toEqual({ paid: 2, unpaid: 3 });
    });

    it('a settled day off the schedule settles the nearest charge left', () => {
      // Paid on Saturday the 10th before the plan moved to Fridays; the 9th has its own payment too.
      expect(weekly(['2026-10-10'])).toEqual({ paid: 1, unpaid: 3 });
      expect(weekly(['2026-10-10', '2026-10-09'])).toEqual({ paid: 1, unpaid: 2 });
    });

    it('more settled days than charges leave nothing', () => {
      expect(
        splitMonthCharges(TODAY, SubscriptionFrequency.MONTHLY, TODAY, undefined, ['2026-10-15', '2026-10-12']),
      ).toEqual({ paid: 0, unpaid: 0 });
    });
  });
});

describe('countChargesBetween', () => {
  const from = new Date(2026, 4, 8);
  const to = new Date(2026, 4, 31);

  it('counts the charges between two days, both included', () => {
    expect(countChargesBetween('2026-05-11', SubscriptionFrequency.WEEKLY, from, to)).toBe(3);
    expect(countChargesBetween('2026-05-08', SubscriptionFrequency.WEEKLY, from, to)).toBe(4);
    expect(countChargesBetween('2026-05-31', SubscriptionFrequency.MONTHLY, from, to)).toBe(1);
  });

  it('catches a stale next charge up and leaves out days before the range', () => {
    expect(countChargesBetween('2026-04-03', SubscriptionFrequency.WEEKLY, from, to)).toBe(4);
  });

  it('leaves out charges already paid ahead of their day', () => {
    expect(
      countChargesBetween('2026-05-11', SubscriptionFrequency.WEEKLY, from, to, new Set(['2026-05-11'])),
    ).toBe(2);
  });

  it('counts nothing without a next charge', () => {
    expect(countChargesBetween(null, SubscriptionFrequency.MONTHLY, from, to)).toBe(0);
  });

  it('steps on the billing day from a next charge clamped to a short month (#1842)', () => {
    // Billed on the 31st, next due 30 Apr: the one after is 31 May, past a window ending 30 May.
    const plan = { frequency: SubscriptionFrequency.MONTHLY, billingDay: 31 };
    expect(countChargesBetween('2027-04-30', plan, new Date(2027, 3, 30), new Date(2027, 4, 30))).toBe(1);
    expect(countChargesBetween('2027-02-28', plan, new Date(2027, 2, 29), new Date(2027, 2, 31))).toBe(1);
  });
});

describe('settledDateOf', () => {
  const monthly = (nextChargeDate: string | null) => ({
    nextChargeDate,
    frequency: SubscriptionFrequency.MONTHLY,
  });

  it('settles the next charge with a payment a few days early or late', () => {
    expect(settledDateOf(monthly('2026-11-21'), '2026-11-18')).toBe('2026-11-21');
    expect(settledDateOf(monthly('2026-11-21'), '2026-11-23')).toBe('2026-11-21');
  });

  it("settles the period's own charge with a receipt dated a period back", () => {
    expect(settledDateOf(monthly('2026-11-21'), '2026-10-21')).toBe('2026-10-21');
    expect(settledDateOf(monthly('2026-11-21'), '2026-08-20')).toBe('2026-08-21');
  });

  it('keeps the day clamped to short months, as the calendar does', () => {
    expect(settledDateOf(monthly('2026-03-31'), '2026-02-27')).toBe('2026-02-28');
  });

  it('steps by weeks for a weekly subscription', () => {
    const weekly = { nextChargeDate: '2026-11-20', frequency: SubscriptionFrequency.WEEKLY };
    expect(settledDateOf(weekly, '2026-11-06')).toBe('2026-11-06');
  });

  it('is the payment day itself without a next charge', () => {
    expect(settledDateOf(monthly(null), '2026-10-21')).toBe('2026-10-21');
  });
});

describe('paidAhead (#608)', () => {
  const charge = (chargeDate: string) => ({ chargeDate, expectedDate: '2026-11-28' });

  it('is a payment within one interval before its charge', () => {
    expect(paidAhead(charge('2026-11-20'), SubscriptionFrequency.MONTHLY)).toBe(true);
    expect(paidAhead(charge('2026-11-14'), SubscriptionFrequency.MONTHLY)).toBe(true);
  });

  it("is not a past period's payment recorded against the next charge", () => {
    expect(paidAhead(charge('2026-10-28'), SubscriptionFrequency.MONTHLY)).toBe(false);
    // Posted a day late, and on the 31st for a charge clamped to the 28th.
    expect(paidAhead(charge('2026-10-29'), SubscriptionFrequency.MONTHLY)).toBe(false);
    expect(
      paidAhead({ chargeDate: '2026-01-31', expectedDate: '2026-02-28' }, SubscriptionFrequency.MONTHLY),
    ).toBe(false);
    expect(paidAhead(charge('2026-11-14'), SubscriptionFrequency.WEEKLY)).toBe(false);
    expect(paidAhead({ chargeDate: '2026-11-20', expectedDate: null }, SubscriptionFrequency.MONTHLY)).toBe(false);
  });
});

describe('paidAheadDays (#608, #601)', () => {
  const today = '2026-11-20';
  const monthly = [{ id: 'monthly', frequency: SubscriptionFrequency.MONTHLY }];
  const october = { subscriptionId: 'monthly', chargeDate: '2026-10-28', expectedDate: '2026-10-28' };

  it("reads each charge by its own subscription's interval", () => {
    const charge = { subscriptionId: 'weekly', chargeDate: '2026-11-14', expectedDate: '2026-11-28' };
    const weekly = [{ id: 'weekly', frequency: SubscriptionFrequency.WEEKLY }];
    const lastWeek = { subscriptionId: 'weekly', chargeDate: '2026-11-07', expectedDate: '2026-11-07' };

    // Two weeks before: last week's payment for a weekly plan, an early one for a monthly plan.
    expect(paidAheadDays([charge, lastWeek], weekly, today).size).toBe(0);
    expect(
      paidAheadDays([{ ...charge, subscriptionId: 'monthly' }, october], monthly, today),
    ).toEqual(new Map([['monthly', new Set(['2026-11-28'])]]));
  });

  it("is not paid ahead while the charge before it has no payment: that one's late payment", () => {
    const charge = { subscriptionId: 'monthly', chargeDate: '2026-11-20', expectedDate: '2026-11-28' };

    expect(paidAheadDays([charge], monthly, today).size).toBe(0);
    expect(paidAheadDays([charge, october], monthly, today).size).toBe(1);
  });

  it('leaves out charges before today', () => {
    expect(paidAheadDays([october], monthly, today).size).toBe(0);
  });
});
