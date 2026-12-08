import { SubscriptionFrequency } from '@/entities/subscription.entity';
import { convertStrict, UnratedRowsError } from '@/modules/insights/analyzers/unrated-rows';
import { monthlyTotalOf } from '@/modules/insights/stoic/subscription-monthly';

const rates = new Map([
  ['EUR', 1],
  ['USD', 0.5],
]);

describe('convertStrict', () => {
  it('converts a currency that has a rate', () => {
    expect(convertStrict(rates, '10', 'usd')).toBe(5);
  });

  it('throws for a currency with no rate, rather than counting it as nothing', () => {
    expect(() => convertStrict(rates, 10, 'XTS')).toThrow(UnratedRowsError);
  });

  it('lets a zero amount in such a currency stay zero', () => {
    expect(convertStrict(rates, 0, 'XTS')).toBe(0);
  });
});

describe('monthlyTotalOf', () => {
  const item = (amount: number, currency: string, frequency = SubscriptionFrequency.MONTHLY) => ({
    amount,
    currency,
    frequency,
  });

  it('adds what the subscriptions cost a month at their own frequency', () => {
    expect(
      monthlyTotalOf(
        [item(10, 'EUR'), item(24, 'USD', SubscriptionFrequency.ANNUAL), item(6, 'EUR', SubscriptionFrequency.QUARTERLY)],
        rates,
      ),
    ).toBe(13);
  });

  it('is unknown, not smaller, while one subscription is in a currency with no rate', () => {
    expect(monthlyTotalOf([item(10, 'EUR'), item(9.99, 'XTS')], rates)).toBeNull();
  });
});
