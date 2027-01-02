import { describe, expect, it } from 'vitest';
import {
  SubscriptionFrequency,
  SubscriptionRiskStatus,
} from '../../../../src/entities/subscription.entity';
import {
  advancePastCharge,
  type PaidCharge,
  restoreChargePaidEarly,
} from '../../../../src/modules/subscriptions/advance-past-charge';
import { settledDateOf } from '../../../../src/modules/subscriptions/charge-calendar.util';
import { rollForward } from '../../../../src/modules/subscriptions/missed-charge';

const LONG_AGO = '2026-01-01';

const subscription = (
  frequency: SubscriptionFrequency,
  next: string,
  options: { last?: string; billingDay?: number; addedOn?: string } = {},
) =>
  ({
    id: 'sub-1',
    workspaceId: 'ws-1',
    frequency,
    nextChargeDate: next,
    lastChargeDate: options.last ?? null,
    billingDay: options.billingDay ?? null,
    createdAt: new Date(`${options.addedOn ?? LONG_AGO}T12:00:00`),
    riskStatus: SubscriptionRiskStatus.NONE,
    detectionMeta: null,
  }) as any;
const day = (value: unknown) =>
  value instanceof Date
    ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
    : String(value).slice(0, 10);

/** Books a payment the way the service does, against the payments already booked. */
const pay = (sub: any, ledger: PaidCharge[], chargeDay: string): PaidCharge => {
  const expectedDate = advancePastCharge(sub, chargeDay, [...ledger]);
  const charge = { chargeDate: chargeDay, expectedDate };
  ledger.push(charge);
  return charge;
};
/** Removes a payment the way the service does. */
const remove = (sub: any, ledger: PaidCharge[], charge: PaidCharge) => {
  ledger.splice(ledger.indexOf(charge), 1);
  restoreChargePaidEarly(sub, charge, ledger);
};
/**
 * The sweep on `today`, which moves a charge on the day after it (#2104); `linked` says a payee
 * rule links the payments and none came.
 */
const sweep = async (sub: any, today: Date, linked = false) => {
  const charges = {
    exists: async () => false,
    manager: { query: async () => (linked ? [1] : []) },
  } as any;
  const fail = (message: string) => {
    throw new Error(message);
  };
  await rollForward([sub], { save: async (row: unknown) => row }, charges, async () => day(today), {
    error: fail,
  });
  sub.nextChargeDate = day(sub.nextChargeDate);
  sub.lastChargeDate = day(sub.lastChargeDate);
};

describe('advancePastCharge', () => {
  it('a subscription added this month, paid before its charge, pays that charge early (#1361)', () => {
    const sub = subscription(SubscriptionFrequency.MONTHLY, '2026-12-27', { addedOn: '2026-12-10' });
    expect(pay(sub, [], '2026-12-13').expectedDate).toBe('2026-12-27');
    expect(day(sub.nextChargeDate)).toBe('2027-01-27');
    expect(day(sub.lastChargeDate)).toBe('2026-12-13');
  });

  it('pays early when the charge before is paid', () => {
    const sub = subscription(SubscriptionFrequency.ANNUAL, '2026-12-27');
    const ledger = [{ chargeDate: '2025-12-27', expectedDate: '2025-12-27' }];
    pay(sub, ledger, '2026-12-13');
    expect(day(sub.nextChargeDate)).toBe('2027-12-27');
  });

  it('settles the charge before when nothing paid it, and the next stays', () => {
    const sub = subscription(SubscriptionFrequency.MONTHLY, '2026-12-27', { last: '2026-11-27' });
    expect(pay(sub, [], '2026-12-13').expectedDate).toBe('2026-11-27');
    expect(day(sub.nextChargeDate)).toBe('2026-12-27');
  });

  it('a tie goes to the charge before, even when that one is paid', () => {
    // 27 Nov to 12 Dec and 12 Dec to 27 Dec are both 15 days.
    const sub = subscription(SubscriptionFrequency.MONTHLY, '2026-12-27');
    const ledger = [{ chargeDate: '2026-11-27', expectedDate: '2026-11-27' }];
    expect(pay(sub, ledger, '2026-12-12').expectedDate).toBe('2026-11-27');
    expect(day(sub.nextChargeDate)).toBe('2026-12-27');
  });

  it('billing day 31: the charge before 28 Feb is 31 Jan', () => {
    const sub = subscription(SubscriptionFrequency.MONTHLY, '2027-02-28', { billingDay: 31 });
    expect(day(settledDateOf(sub, '2027-02-13'))).toBe('2027-01-31');
  });

  it('weekly: the sweep moved the charge on, its payment comes 0 to 4 days late', async () => {
    for (const paidOn of ['2026-12-04', '2026-12-05', '2026-12-07', '2026-12-08']) {
      const sub = subscription(SubscriptionFrequency.WEEKLY, '2026-12-04');
      await sweep(sub, new Date(2026, 11, 5, 6));
      expect(pay(sub, [], paidOn).expectedDate).toBe('2026-12-04');
      expect(day(sub.nextChargeDate)).toBe('2026-12-11');
    }
  });

  it('weekly: every payment 4 days late, the sweep daily, the schedule never drifts', async () => {
    const sub = subscription(SubscriptionFrequency.WEEKLY, '2026-12-04');
    const ledger: PaidCharge[] = [];
    const seen: string[] = [];
    for (let date = 4; date <= 29; date++) {
      const today = `2026-12-${String(date).padStart(2, '0')}`;
      if (day(sub.nextChargeDate) < today) await sweep(sub, new Date(2026, 11, date, 6));
      if ([8, 15, 22, 29].includes(date)) {
        seen.push(`${pay(sub, ledger, today).expectedDate} next ${day(sub.nextChargeDate)}`);
      }
    }
    expect(seen).toEqual([
      '2026-12-04 next 2026-12-11',
      '2026-12-11 next 2026-12-18',
      '2026-12-18 next 2026-12-25',
      '2026-12-25 next 2027-01-01',
    ]);
  });

  it('biweekly: a payment midway after the sweep settles the charge before', async () => {
    const sub = subscription(SubscriptionFrequency.BIWEEKLY, '2026-12-01');
    await sweep(sub, new Date(2026, 11, 2, 6));
    pay(sub, [], '2026-12-08');
    expect(day(sub.nextChargeDate)).toBe('2026-12-15');
  });

  it('billing day 31: a Feb payment nearer 31 Jan than 28 Feb pays 31 Jan', async () => {
    const sub = subscription(SubscriptionFrequency.MONTHLY, '2027-01-31', { billingDay: 31 });
    await sweep(sub, new Date(2027, 1, 1, 6));
    expect(day(sub.nextChargeDate)).toBe('2027-02-28');
    expect(pay(sub, [], '2027-02-13').expectedDate).toBe('2027-01-31');
    expect(day(sub.nextChargeDate)).toBe('2027-02-28');
  });

  it('annual on 29 Feb: paid early in the leap year', () => {
    const sub = subscription(SubscriptionFrequency.ANNUAL, '2028-02-29', {
      billingDay: 29,
      addedOn: '2028-02-01',
    });
    expect(pay(sub, [], '2028-02-10').expectedDate).toBe('2028-02-29');
    expect(day(sub.nextChargeDate)).toBe('2029-02-28');
  });

  it('weekly: a statement read newest first moves the schedule once', () => {
    const sub = subscription(SubscriptionFrequency.WEEKLY, '2026-12-06');
    const ledger: PaidCharge[] = [];
    pay(sub, ledger, '2026-12-13');
    expect(day(sub.nextChargeDate)).toBe('2026-12-20');
    pay(sub, ledger, '2026-12-06');
    expect(day(sub.nextChargeDate)).toBe('2026-12-20');
  });

  it('a second payment in the month does not move it again', () => {
    const sub = subscription(SubscriptionFrequency.MONTHLY, '2026-12-27', { addedOn: '2026-12-01' });
    const ledger: PaidCharge[] = [];
    pay(sub, ledger, '2026-12-13');
    expect(pay(sub, ledger, '2026-12-14').expectedDate).toBe('2026-12-27');
    expect(day(sub.nextChargeDate)).toBe('2027-01-27');
  });
});

describe('restoreChargePaidEarly', () => {
  it('brings back the charge an early payment paid when that payment goes', () => {
    const sub = subscription(SubscriptionFrequency.MONTHLY, '2026-12-27', { addedOn: '2026-12-01' });
    const ledger: PaidCharge[] = [];
    const payment = pay(sub, ledger, '2026-12-13');
    remove(sub, ledger, payment);
    expect(day(sub.nextChargeDate)).toBe('2026-12-27');
  });

  it('quarterly the same way', () => {
    const sub = subscription(SubscriptionFrequency.QUARTERLY, '2027-01-15', { addedOn: '2026-12-01' });
    const ledger: PaidCharge[] = [];
    const payment = pay(sub, ledger, '2026-12-20');
    expect(day(sub.nextChargeDate)).toBe('2027-04-15');
    remove(sub, ledger, payment);
    expect(day(sub.nextChargeDate)).toBe('2027-01-15');
  });

  it('keeps the schedule while another payment still pays that charge', () => {
    const sub = subscription(SubscriptionFrequency.MONTHLY, '2026-12-27', { addedOn: '2026-12-01' });
    const ledger: PaidCharge[] = [];
    const first = pay(sub, ledger, '2026-12-13');
    pay(sub, ledger, '2026-12-14');
    remove(sub, ledger, first);
    expect(day(sub.nextChargeDate)).toBe('2027-01-27');
  });

  it('leaves the schedule alone for a payment that was not early', async () => {
    const sub = subscription(SubscriptionFrequency.WEEKLY, '2026-12-13');
    await sweep(sub, new Date(2026, 11, 14, 6));
    const ledger: PaidCharge[] = [];
    const payment = pay(sub, ledger, '2026-12-13');
    remove(sub, ledger, payment);
    expect(day(sub.nextChargeDate)).toBe('2026-12-20');
  });

  it('leaves it alone once the schedule moved on since', async () => {
    const sub = subscription(SubscriptionFrequency.MONTHLY, '2026-12-27', { addedOn: '2026-12-01' });
    const ledger: PaidCharge[] = [];
    const payment = pay(sub, ledger, '2026-12-13');
    await sweep(sub, new Date(2027, 0, 28, 6));
    remove(sub, ledger, payment);
    expect(day(sub.nextChargeDate)).toBe('2027-02-27');
  });

  it('removed after its day passed: the charge is due unpaid, and the sweep calls it missing', async () => {
    const sub = subscription(SubscriptionFrequency.MONTHLY, '2026-12-27', { addedOn: '2026-12-01' });
    const ledger: PaidCharge[] = [];
    const payment = pay(sub, ledger, '2026-12-13');
    remove(sub, ledger, payment);
    expect(day(sub.nextChargeDate)).toBe('2026-12-27');
    await sweep(sub, new Date(2026, 11, 28, 6), true);
    expect(day(sub.nextChargeDate)).toBe('2027-01-27');
    expect(sub.riskStatus).toBe(SubscriptionRiskStatus.MISSING_CHARGE);
  });

  it('a payment moved to a day of the period before: the early charge is owed again', () => {
    const sub = subscription(SubscriptionFrequency.MONTHLY, '2026-12-27', { last: '2026-11-27' });
    const ledger: PaidCharge[] = [{ chargeDate: '2026-11-27', expectedDate: '2026-11-27' }];
    const recorded = pay(sub, ledger, '2026-12-13');
    expect(day(sub.nextChargeDate)).toBe('2027-01-27');
    // linkCharge: the hand-recorded payment is linked to a bank row of 28 Nov.
    ledger.splice(ledger.indexOf(recorded), 1);
    restoreChargePaidEarly(sub, recorded, ledger);
    const relinked = pay(sub, ledger, '2026-11-28');
    expect(relinked.expectedDate).toBe('2026-11-27');
    expect(day(sub.nextChargeDate)).toBe('2026-12-27');
  });
});
