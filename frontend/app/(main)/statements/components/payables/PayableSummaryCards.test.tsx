import { cleanup, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PayablesSummary } from '@/app/lib/payables-api';
import PayableSummaryCards from './PayableSummaryCards';

const labels = {
  toPay: 'To pay',
  overdue: 'Overdue',
  dueThisWeek: 'Due this week',
  paidTotal: 'Paid',
  itemsCount: { one: '{{count}} bill', few: '{{count}} bills', many: '{{count}} bills' },
  convertedNote: 'In {currency}, converted from {currencies}',
};
const summary = (overrides: Partial<PayablesSummary> = {}): PayablesSummary => ({
  toPay: 10,
  overdue: 0,
  dueThisWeek: 10,
  paidThisMonth: 0,
  paidTotal: 0,
  toPayCount: 1,
  overdueCount: 0,
  paidTotalCount: 0,
  dueThisWeekCount: 1,
  unbookedTotal: 0,
  unbookedCount: 0,
  overpaidTotal: 0,
  convertedCurrencies: [],
  ...overrides,
});

/** A bill in a currency with no rate counts at face value, and the cards say so (#787). */
describe('PayableSummaryCards and missing rates', () => {
  it('names the currencies counted at face value, with the way to set a rate', () => {
    render(<PayableSummaryCards summary={summary({ missingRates: ['XTS'] })} currency="EUR" labels={labels} />);

    expect(screen.getByRole('status')).toHaveTextContent('XTS');
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/settings/profile?tab=data&section=exchange-rates',
    );
  });

  it('prefills the earliest day a rate is missing for', () => {
    render(
      <PayableSummaryCards
        summary={summary({ missingRates: ['XTS', 'XTT'], missing: [{ currency: 'XTS', firstDay: '2026-03-09' }, { currency: 'XTT', firstDay: '2026-03-04' }] })}
        currency="EUR"
        labels={labels}
      />,
    );

    expect(screen.getByRole('link')).toHaveAttribute('href', '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04');
  });

  it('says nothing about rates when every bill had one', () => {
    render(<PayableSummaryCards summary={summary()} currency="EUR" labels={labels} />);

    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('PayableSummaryCards counts', () => {
  it('says "1 bill" and "2 bills"', () => {
    render(
      <PayableSummaryCards
        summary={summary({ toPayCount: 1, dueThisWeekCount: 2 })}
        currency="EUR"
        labels={labels}
      />,
    );

    expect(screen.getByText('1 bill')).toBeInTheDocument();
    expect(screen.getByText('2 bills')).toBeInTheDocument();
  });
});

describe('PayableSummaryCards: not in an account yet', () => {
  const unbookedPart = (container: HTMLElement) => container.querySelector('.seneca-payable-summary__unbooked');

  it('shows the part beside a Paid figure', () => {
    const { container } = render(
      <PayableSummaryCards summary={summary({ paidTotal: 100, paidTotalCount: 1, unbookedTotal: 32 })} currency="USD" labels={labels} />,
    );

    expect(unbookedPart(container)).not.toBeNull();
  });

  it('hides it while Paid is a dash for a currency with no rate', () => {
    const { container } = render(
      <PayableSummaryCards
        summary={summary({ paidTotal: null, paidTotalCount: 1, unbookedTotal: 32, missingRates: ['XTS'] })}
        currency="USD"
        labels={labels}
      />,
    );

    expect(unbookedPart(container)).toBeNull();
  });
});

/** Received counts money a client is owed back until a refund can be recorded: the card says so (#1749). */
describe('PayableSummaryCards: owed back to clients', () => {
  const owedBack = (container: HTMLElement) => container.querySelector('.seneca-payable-summary__owed-back');

  it('names the part of Received owed back, in the summary currency', () => {
    const { container } = render(
      <PayableSummaryCards
        summary={summary({ paidTotal: 615, paidTotalCount: 1, overpaidTotal: 123 })}
        currency="USD"
        labels={labels}
        direction="receivable"
      />,
    );

    expect(owedBack(container)?.textContent).toContain('$123');
  });

  it('adds no such note on the bills side, where nobody is owed back', () => {
    const { container } = render(
      <PayableSummaryCards
        summary={summary({ paidTotal: 100, paidTotalCount: 1, overpaidTotal: 20 })}
        currency="USD"
        labels={labels}
        direction="payable"
      />,
    );

    expect(owedBack(container)).toBeNull();
  });

  it('says nothing while nothing is owed back, or while Received is a dash', () => {
    const { container } = render(
      <PayableSummaryCards summary={summary({ paidTotal: 615, paidTotalCount: 1 })} currency="USD" labels={labels} direction="receivable" />,
    );
    expect(owedBack(container)).toBeNull();
    cleanup();

    const dash = render(
      <PayableSummaryCards
        summary={summary({ paidTotal: null, paidTotalCount: 1, overpaidTotal: 123, missingRates: ['XTS'] })}
        currency="USD"
        labels={labels}
        direction="receivable"
      />,
    );
    expect(owedBack(dash.container)).toBeNull();
  });
});
