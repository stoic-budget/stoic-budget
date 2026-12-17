import { SubscriptionFrequency } from '@/entities/subscription.entity';
import { hardlySame, matchHandPayments, surelySame } from '@/modules/subscriptions/subscription-merge-match';

const on = (...days: string[]) => days.map(day => ({ id: day, day }));
/** Charged on the 18th of each month. */
const monthly = {
  nextChargeDate: '2026-12-18' as unknown as Date,
  lastChargeDate: null,
  frequency: SubscriptionFrequency.MONTHLY,
};

describe('matchHandPayments', () => {
  it('pairs the payments of one scheduled charge, whatever the days between them', () => {
    const { pairs, unclear } = matchHandPayments(
      on('2026-09-18', '2026-10-25', '2026-11-18'),
      on('2026-10-17'),
      monthly,
    );

    expect([...pairs]).toEqual([['2026-10-25', '2026-10-17']]);
    expect(unclear.size).toBe(0);
  });

  it('pairs two days apart across the halfway point between charges', () => {
    // 2 Nov settles October's charge, 4 Nov November's: still one payment.
    const { pairs } = matchHandPayments(on('2026-11-04'), on('2026-11-02'), monthly);

    expect([...pairs]).toEqual([['2026-11-04', '2026-11-02']]);
  });

  it('never pairs payments more than half a period apart', () => {
    // Both lie nearest the charge of 18 October, a whole month apart.
    const { pairs, unclear } = matchHandPayments(on('2026-10-04'), on('2026-11-01'), monthly);

    expect(pairs.size + unclear.size).toBe(0);
  });

  it('is unclear with two payments by hand for one bank row', () => {
    const { pairs, unclear } = matchHandPayments(
      on('2026-11-18'),
      on('2026-11-17', '2026-11-19'),
      monthly,
    );

    expect(pairs.size).toBe(0);
    expect([...unclear]).toEqual(['2026-11-18']);
  });

  it('is unclear with two bank rows for one payment by hand, and only for those two', () => {
    const { pairs, unclear } = matchHandPayments(
      on('2026-10-18', '2026-11-16', '2026-11-20'),
      on('2026-11-18'),
      monthly,
    );

    expect(pairs.size).toBe(0);
    expect([...unclear]).toEqual(['2026-11-16', '2026-11-20']);
  });

  it('goes by the last charge when there is no next one, and by the days alone without either', () => {
    const noNext = { ...monthly, nextChargeDate: null };
    const lastKnown = { ...noNext, lastChargeDate: '2026-11-18' as unknown as Date };

    expect(matchHandPayments(on('2026-11-25'), on('2026-11-18'), lastKnown).pairs.size).toBe(1);
    expect(matchHandPayments(on('2026-11-25'), on('2026-11-18'), noNext).pairs.size).toBe(0);
    expect(matchHandPayments(on('2026-11-20'), on('2026-11-18'), noNext).pairs.size).toBe(1);
  });
});

describe('surelySame and hardlySame', () => {
  const payment = (day: string, amount: number, currency = 'USD') => ({
    id: day,
    day,
    amount,
    currency,
  });

  it.each([
    ['days apart at one amount', payment('2026-11-18', 20), payment('2026-11-20', 20), true, false],
    ['in two currencies', payment('2026-11-18', 20), payment('2026-11-20', 74, 'ILS'), true, false],
    ['at another amount', payment('2026-11-18', 20), payment('2026-11-18', 8), false, false],
    ['a week apart', payment('2026-11-18', 20), payment('2026-11-25', 20), false, false],
    ['a week apart at another amount', payment('2026-11-18', 20), payment('2026-11-25', 8), false, true],
  ])('%s', (_, a, b, surely, hardly) => {
    expect(surelySame(a, b)).toBe(surely);
    expect(hardlySame(a, b)).toBe(hardly);
  });
});
