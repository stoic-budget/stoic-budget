// @vitest-environment jsdom
import { expectRateLink } from '@/app/test/rate-link';
import { render, screen } from '@testing-library/react';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { LoanSchedule, LoanTermsItem } from '@/app/lib/contracts';
import { LoanTermsCard } from './LoanTermsCard';

vi.mock('@/app/components/versions/ReadOnlyHint', () => ({
  ReadOnlyHint: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import(
    '@/app/components/dashboard/__tests__/intlayer-mock'
  );
  return {
    useIntlayer: () =>
      autoDictionary({
        ahead: value('Ahead of plan by {{amount}}'),
        behind: value('Behind plan by {{amount}}'),
        originalPlan: value('Original plan: paid off {{date}}, interest in total {{amount}}'),
        noDateLeft: value('No payment date is left in the plan; {{amount}} is still owed'),
        tooLargeToPlan: value('Too large to work out a payoff date'),
        standingHint: value('Every payment counts as debt repaid'),
        unconvertedNote: value('Not in the real balance, no exchange rate: {{list}}'),
      }),
  };
});

const terms: LoanTermsItem = {
  id: 'terms-1',
  walletId: 'wallet-1',
  currency: 'USD',
  principal: '1200.00',
  startDate: '2026-01-10',
  termMonths: 12,
  paymentDay: 10,
  method: 'annuity',
  dayCount: '30/360',
  annualRate: '6.0000',
  rateChanges: [],
  extraPayments: [],
  recurringExtra: null,
  extraMode: 'reduce_term',
  autoSplit: false,
  remindDaysBefore: null,
  createdAt: '2026-01-10T00:00:00.000Z',
  updatedAt: '2026-01-10T00:00:00.000Z',
};

const summary = { periods: 12, payoffDate: '2027-01-10', totalInterest: 40, totalPaid: 1240, regularPayment: 103.3 };

const schedule = (patch: Partial<LoanSchedule> = {}): LoanSchedule => ({
  currency: 'USD',
  startDate: '2026-01-10',
  principal: 1200,
  today: '2026-02-20',
  unconvertedCurrencies: [],
  plan: { ...summary, rows: [] },
  actual: { balance: 1000, plannedBalance: 1100, difference: -100 },
  projection: null,
  ...patch,
});

const card = (value: LoanSchedule) =>
  render(
    <LoanTermsCard
      terms={terms}
      schedule={value}
      money={amount => `$${amount}`}
      locale="en"
      onEdit={() => {}}
    />,
  );

describe('LoanTermsCard', () => {
  it('says beside the standing how a payment counts against the plan', () => {
    card(schedule());
    expect(screen.getByText('Ahead of plan by $100')).toBeInTheDocument();
    expect(screen.getByText('Every payment counts as debt repaid')).toBeInTheDocument();
  });

  it('quotes the regular payment, not a first one that carries the odd days of the first period', () => {
    const row = (period: number, date: string, payment: number) => ({
      period,
      date,
      annualRate: 6,
      payment,
      interest: 10,
      principal: payment - 10,
      extra: 0,
      balance: 1200 - period * 100,
      actualBalance: null,
    });
    // No real balance yet: the plan is all there is to quote.
    card(
      schedule({
        today: '2026-01-20',
        actual: null,
        plan: { ...summary, rows: [row(1, '2026-03-10', 131.4), row(2, '2026-04-10', 103.3)] },
      }),
    );
    expect(screen.getByText('$103.3')).toBeInTheDocument();
    expect(screen.queryByText('$131.4')).toBeNull();
  });

  it('tells the payoff and the interest left from the real balance, the plan named as such (#1812)', () => {
    // Extra payments brought the debt down: the loan ends earlier, with less interest.
    card(
      schedule({
        actual: { balance: 600, plannedBalance: 1100, difference: -500 },
        projection: {
          periods: 6,
          payoffDate: '2026-08-10',
          totalInterest: 9.5,
          totalPaid: 609.5,
          // Extra payments that shorten the term keep the payment.
          regularPayment: 103.3,
          from: '2026-02-10',
          startBalance: 600,
          rows: [],
        },
      }),
    );
    expect(screen.getByText('regularPayment').nextSibling).toHaveTextContent('$103.3');
    expect(screen.getByText('payoffDate').nextSibling).toHaveTextContent('Aug 10, 2026');
    expect(screen.getByText('interestLeft').nextSibling).toHaveTextContent('$9.5');
    expect(screen.queryByText('totalInterest')).toBeNull();
    expect(
      screen.getByText('Original plan: paid off Jan 10, 2027, interest in total $40'),
    ).toBeInTheDocument();
  });

  /** The real balance's projection, paying `regularPayment` a month. */
  const projected = (regularPayment: number) => ({
    periods: 10,
    payoffDate: '2027-01-10',
    totalInterest: 20,
    totalPaid: 1020,
    regularPayment,
    from: '2026-02-10',
    startBalance: 1000,
    rows: [],
  });

  it('quotes the lower payment of a loan ahead of plan whose extra payments lower it', () => {
    card(
      schedule({
        actual: { balance: 600, plannedBalance: 1100, difference: -500 },
        projection: projected(61.2),
      }),
    );
    expect(screen.getByText('regularPayment').nextSibling).toHaveTextContent('$61.2');
  });

  it('keeps the terms\' payment on a loan behind plan, not the catch-up one', () => {
    card(
      schedule({
        actual: { balance: 1150, plannedBalance: 1100, difference: 50 },
        projection: projected(118.6),
      }),
    );
    expect(screen.getByText('regularPayment').nextSibling).toHaveTextContent('$103.3');
  });

  it('shows no payoff still to come once nothing is owed', () => {
    card(schedule({ actual: { balance: 0, plannedBalance: 1100, difference: -1100 }, projection: null }));
    expect(screen.queryByText('payoffDate')).toBeNull();
    expect(screen.queryByText('regularPayment')).toBeNull();
    expect(screen.getByText('owedToday').nextSibling).toHaveTextContent('$0');
    expect(screen.getByText(/^Original plan: paid off Jan 10, 2027/)).toBeInTheDocument();
  });

  it('says why there is no payoff date when money is still owed past the last payment date', () => {
    card(schedule({ actual: { balance: 500, plannedBalance: 0, difference: 500 }, projection: null }));
    expect(
      screen.getByText('No payment date is left in the plan; $500 is still owed'),
    ).toBeInTheDocument();
    expect(screen.queryByText('payoffDate')).toBeNull();
  });

  it('says a balance too large to plan has no payoff date, rather than looking paid off', () => {
    const row = { period: 2, date: '2026-03-10', annualRate: 6, payment: 103.3, interest: 5, principal: 98.3, extra: 0, balance: 1000, actualBalance: null };
    card(
      schedule({
        actual: { balance: 2e12, plannedBalance: 1100, difference: 2e12 - 1100 },
        projection: null,
        plan: { ...summary, rows: [row] },
      }),
    );
    expect(screen.getByText('Too large to work out a payoff date')).toBeInTheDocument();
    expect(screen.queryByText('payoffDate')).toBeNull();
  });

  it('keeps the hint about interest looking like being ahead off a loan behind plan', () => {
    card(schedule({ actual: { balance: 1150, plannedBalance: 1100, difference: 50 } }));
    expect(screen.getByText('Behind plan by $50')).toBeInTheDocument();
    expect(screen.queryByText('Every payment counts as debt repaid')).toBeNull();
  });

  it('names the currencies left out of the real balance', () => {
    card(schedule({ unconvertedCurrencies: ['ZZX', 'ZZY'] }));
    expect(
      screen.getByText(/Not in the real balance, no exchange rate: ZZX, ZZY/),
    ).toBeInTheDocument();
    expectRateLink();
  });

  it('has no standing, and no hint, without a real balance', () => {
    card(schedule({ actual: null }));
    expect(screen.queryByText('Every payment counts as debt repaid')).toBeNull();
    expect(screen.queryByText(/no exchange rate/)).toBeNull();
  });
});
