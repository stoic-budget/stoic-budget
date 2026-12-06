import { SubscriptionFrequency } from '@/entities/subscription.entity';
import { columnDay, projectMonthlyCharges, splitMonthCharges } from '@/modules/subscriptions/charge-calendar.util';
import { pinZone } from '../../pin-zone';

describe.each(['America/New_York', 'UTC', 'Europe/Berlin'])('a next charge on the 1st in %s', zone => {
  pinZone(zone);

  // As the service passes a `date` column: new Date('YYYY-MM-DD'), midnight UTC.
  const next = () => new Date('2027-01-01');

  it('lands in January of the calendar', () => {
    const buckets = projectMonthlyCharges(next(), SubscriptionFrequency.ANNUAL, new Date(2026, 11, 15), 3);

    expect(buckets).toEqual([0, 1, 0]);
  });

  it('is not before today when it is due today', () => {
    // The reminder and the 30-day count compare this day with local midnight.
    expect(columnDay(next()) < new Date(2027, 0, 1)).toBe(false);
    expect(columnDay(next()).getTime()).toBe(new Date(2027, 0, 1).getTime());
  });

  it('keeps a date built from local parts in its own month', () => {
    const buckets = projectMonthlyCharges(
      new Date(2027, 0, 1),
      SubscriptionFrequency.ANNUAL,
      new Date(2026, 11, 15),
      3,
    );

    expect(buckets).toEqual([0, 1, 0]);
  });

  it('is still to pay in January on the last day of December', () => {
    const month = { start: new Date(2027, 0, 1), end: new Date(2027, 0, 31) };

    expect(splitMonthCharges(next(), SubscriptionFrequency.ANNUAL, new Date(2026, 11, 31), month)).toEqual({
      paid: 0,
      unpaid: 1,
    });
  });
});
