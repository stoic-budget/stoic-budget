// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DonutSlice } from '@/app/components/charts/CategoryDonut';
import { OverviewMonthProvider } from '@/app/components/dashboard/overview-month';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { SubscriptionsMonthWidget } from './SubscriptionsMonthWidget';

const apiGet = vi.hoisted(() => vi.fn());

vi.mock('@/app/lib/api', () => ({ default: { get: apiGet }, apiBaseUrl: '/api/v1' }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/components/charts/lazy-charts', () => ({
  LazyCategoryDonut: ({ slices }: { slices: DonutSlice[] }) => (
    <div data-testid="donut">
      {slices
        .map(slice => `${slice.key}:${slice.value}${slice.details ? `[${slice.details.join('|')}]` : ''}`)
        .join(',')}
    </div>
  ),
}));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return {
    useIntlayer: (key: string) =>
      autoDictionary({
        paid: { value: 'Paid' },
        price: { value: 'price {{amount}}' },
        paidPart: { value: 'paid {{amount}}' },
        withoutPayment: { value: 'without a payment: {{amount}}' },
        toCome: { value: 'to come: {{amount}}' },
        // Which sentence the card picks depends on the month (#787).
        missingRates: {
          value: key === 'categoryPage' ? 'Not counted: {{currencies}}' : 'At face value: {{currencies}}',
        },
      }),
    useLocale: () => ({ locale: 'en' }),
  };
});
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const PAID = 14;
const UNPAID = 237.5;
const item = (overrides = {}) => ({
  subscriptionId: 'sub-1',
  vendorName: 'ACME Music',
  vendorDomain: null,
  amount: PAID,
  paid: true,
  nextChargeDate: '2026-11-03',
  ...overrides,
});
const status = (overrides = {}) => ({
  currency: 'EUR',
  month: '2026-10',
  paidAmount: PAID,
  paidCount: 1,
  unpaidAmount: UNPAID,
  unpaidCount: 1,
  paidByCurrency: [{ currency: 'EUR', amount: PAID }],
  unpaidByCurrency: [{ currency: 'EUR', amount: UNPAID }],
  items: [
    item({
      subscriptionId: 'sub-2',
      vendorName: 'Example Cloud',
      amount: UNPAID,
      paid: false,
      nextChargeDate: '2026-10-28',
    }),
    item(),
  ],
  ...overrides,
});

const money = (value: number) => `${value} €`;
const MONTH = '2026-10';
const MONTHLY = 80;
const summary = (overrides = {}) => ({
  totalMonthlyCost: MONTHLY,
  activeCount: 6,
  upcomingCount: 1,
  upcoming30DaysCount: 4,
  upcoming30DaysAmount: 0,
  priceChangeCount: 2,
  priceChangeYearlyEffect: 24,
  duplicateCount: 0,
  overdueReviewCount: 0,
  realizedAnnualSavings: 0,
  ...overrides,
});
/** Answers each endpoint with its own payload, as the widget asks two. */
const serve = (month: object, totals: object) =>
  apiGet.mockImplementation(async (url: string) => ({
    data: url === '/subscriptions/summary' ? totals : month,
  }));

describe('SubscriptionsMonthWidget', () => {
  beforeEach(() => {
    apiGet.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks for the Overview’s month and names it under the title', async () => {
    apiGet.mockResolvedValue({ data: status() });
    renderWithQuery(
      <OverviewMonthProvider value={MONTH}>
        <SubscriptionsMonthWidget formatAmount={money} />
      </OverviewMonthProvider>,
    );

    expect(await screen.findByText('October 2026')).toBeInTheDocument();
    expect(apiGet).toHaveBeenCalledWith(
      '/subscriptions/month-status',
      expect.objectContaining({ params: { month: MONTH } }),
    );
  });

  it('says on hover what each part is in the subscriptions’ own currencies', async () => {
    apiGet.mockResolvedValue({
      data: status({
        paidByCurrency: [{ currency: 'USD', amount: 10 }],
        unpaidByCurrency: [
          { currency: 'USD', amount: 100 },
          { currency: 'EUR', amount: 25 },
        ],
      }),
    });
    renderWithQuery(<SubscriptionsMonthWidget formatAmount={money} />);

    expect(await screen.findByTestId('donut')).toHaveTextContent(
      `paid:${PAID}[$10.00],unpaid:${UNPAID}[$100.00|€25.00]`,
    );
  });

  it('lists each subscription with its icon, its date or Paid, and its amount', async () => {
    apiGet.mockResolvedValue({ data: status() });
    renderWithQuery(<SubscriptionsMonthWidget formatAmount={money} />);

    // All in the workspace currency: the amount already says it, no extra lines.
    expect(await screen.findByTestId('donut')).toHaveTextContent(`paid:${PAID},unpaid:${UNPAID}`);
    const [unpaid, paid] = screen.getAllByRole('link', { name: /ACME Music|Example Cloud/ });
    expect(unpaid).toHaveTextContent('Example Cloud');
    expect(unpaid).toHaveTextContent('Oct 28');
    expect(unpaid).toHaveTextContent(money(UNPAID));
    expect(paid).toHaveTextContent('ACME Music');
    expect(paid).toHaveTextContent('Paid');
    expect(paid).toHaveTextContent(money(PAID));
    // Initials stand in for a vendor without a bundled mark or domain.
    expect(screen.getByText('E')).toBeInTheDocument();
  });

  const charges = (over = {}) => ({
    price: { currency: 'EUR', amount: PAID },
    settled: 1,
    withoutPayment: 0,
    toCome: 0,
    ...over,
  });

  it('shows what was paid in its own currency beside the price when they differ (#1788)', async () => {
    const PAID_ILS = 50;
    const IN_USD = 15;
    const PRICE = 20;
    apiGet.mockResolvedValue({
      data: status({
        currency: 'USD',
        paidAmount: IN_USD,
        paidByCurrency: [{ currency: 'ILS', amount: PAID_ILS }],
        items: [
          item({
            vendorName: 'Example Radio',
            amount: IN_USD,
            payments: [{ currency: 'ILS', amount: PAID_ILS }],
            charges: charges({ price: { currency: 'USD', amount: PRICE } }),
          }),
        ],
      }),
    });
    renderWithQuery(<SubscriptionsMonthWidget formatAmount={money} />);

    const row = await screen.findByRole('link', { name: /Example Radio/ });
    expect(row).toHaveTextContent(`Paid ₪${PAID_ILS}.00 · price $${PRICE}.00`);
    // The row's amount stays in the workspace currency.
    expect(row).toHaveTextContent(money(IN_USD));
  });

  it('names only the price when the payment was in the workspace currency', async () => {
    const NEW_PRICE = 25;
    apiGet.mockResolvedValue({
      data: status({
        items: [item({ amount: NEW_PRICE, payments: [{ currency: 'EUR', amount: NEW_PRICE }], charges: charges() })],
      }),
    });
    renderWithQuery(<SubscriptionsMonthWidget formatAmount={money} />);

    const row = await screen.findByRole('link', { name: /ACME Music/ });
    expect(row).toHaveTextContent(`Paid · price €${PAID}.00`);
    expect(row).toHaveTextContent(money(NEW_PRICE));
  });

  it('says just Paid when the payment was the price', async () => {
    apiGet.mockResolvedValue({
      data: status({ items: [item({ payments: [{ currency: 'EUR', amount: PAID }], charges: charges() })] }),
    });
    renderWithQuery(<SubscriptionsMonthWidget formatAmount={money} />);

    const row = await screen.findByRole('link', { name: /ACME Music/ });
    expect(row).not.toHaveTextContent('price');
    expect(row).not.toHaveTextContent('·');
  });

  it('says what the amount is made of when a payment sits beside charges without one', async () => {
    // $5 a week: one charge paid $6, four counted at the price with no payment: $26.
    const WEEKLY = 5;
    const PAID_USD = 6;
    const TOTAL = PAID_USD + 4 * WEEKLY;
    apiGet.mockResolvedValue({
      data: status({
        currency: 'USD',
        items: [
          item({
            amount: TOTAL,
            payments: [{ currency: 'USD', amount: PAID_USD }],
            charges: { price: { currency: 'USD', amount: WEEKLY }, settled: 1, withoutPayment: 4, toCome: 0 },
          }),
        ],
      }),
    });
    renderWithQuery(<SubscriptionsMonthWidget formatAmount={money} />);

    const row = await screen.findByRole('link', { name: /ACME Music/ });
    expect(row).toHaveTextContent(`Paid $${PAID_USD}.00 · without a payment: 4 × $${WEEKLY}.00`);
    expect(row).toHaveTextContent(money(TOTAL));
  });

  it('names the paid part and what is still to come on a row not paid yet', async () => {
    const WEEKLY = 5;
    const PAID_USD = 6;
    apiGet.mockResolvedValue({
      data: status({
        currency: 'USD',
        items: [
          item({
            paid: false,
            nextChargeDate: '2026-10-28',
            amount: PAID_USD + 3 * WEEKLY,
            payments: [{ currency: 'USD', amount: PAID_USD }],
            charges: { price: { currency: 'USD', amount: WEEKLY }, settled: 1, withoutPayment: 0, toCome: 3 },
          }),
        ],
      }),
    });
    renderWithQuery(<SubscriptionsMonthWidget formatAmount={money} />);

    const row = await screen.findByRole('link', { name: /ACME Music/ });
    expect(row).toHaveTextContent(`Oct 28 · paid $${PAID_USD}.00 · to come: 3 × $${WEEKLY}.00`);
  });

  it('links each row to its subscription, ringed on the Subscriptions page', async () => {
    apiGet.mockResolvedValue({ data: status() });
    renderWithQuery(<SubscriptionsMonthWidget formatAmount={money} />);

    const row = await screen.findByRole('link', { name: /Example Cloud/ });
    expect(row).toHaveAttribute('href', `/subscriptions?focus=${encodeURIComponent('subscription:sub-2')}`);
  });

  it('names the currencies without a rate and the way to set one, with dashes for what adds them (#787)', async () => {
    serve(
      status({
        missingRates: ['XTS'],
        paidAmount: null,
        unpaidAmount: null,
        items: [item({ amount: null })],
      }),
      summary(),
    );
    renderWithQuery(
      <OverviewMonthProvider value={MONTH}>
        <SubscriptionsMonthWidget formatAmount={money} />
      </OverviewMonthProvider>,
    );

    const line = await screen.findByRole('link', { name: 'Not counted: XTS' });
    expect(line).toHaveAttribute('href', '/settings/profile?tab=data&section=exchange-rates');
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('prefills the earliest day a charge lacks a rate', async () => {
    serve(status({ missingRates: ['XTS', 'XTT'], missing: [{ currency: 'XTS', firstDay: '2026-03-09' }, { currency: 'XTT', firstDay: '2026-03-04' }] }), summary());
    renderWithQuery(
      <OverviewMonthProvider value={MONTH}>
        <SubscriptionsMonthWidget formatAmount={money} />
      </OverviewMonthProvider>,
    );

    const line = await screen.findByRole('link', { name: 'Not counted: XTS, XTT' });
    expect(line).toHaveAttribute('href', '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04');
  });

  it('adds no rate line when every currency has a rate', async () => {
    apiGet.mockResolvedValue({ data: status() });
    renderWithQuery(<SubscriptionsMonthWidget formatAmount={money} />);

    await screen.findByText('Example Cloud');
    const hrefs = screen.getAllByRole('link').map(link => link.getAttribute('href'));
    expect(hrefs).not.toContain('/settings/profile?tab=data&section=exchange-rates');
  });

  it('leaves an empty part out of the ring but keeps the subscription', async () => {
    apiGet.mockResolvedValue({
      data: status({ paidAmount: 0, paidCount: 0, items: [item({ paid: false, amount: UNPAID })] }),
    });
    renderWithQuery(<SubscriptionsMonthWidget formatAmount={money} />);

    expect(await screen.findByTestId('donut')).toHaveTextContent(`unpaid:${UNPAID}`);
    expect(screen.getByText('ACME Music')).toBeInTheDocument();
  });

  it('shows five subscriptions at most', async () => {
    const items = Array.from({ length: 7 }, (_, index) =>
      item({ subscriptionId: `sub-${index}`, vendorName: `Vendor ${index}` }),
    );
    apiGet.mockResolvedValue({ data: status({ items }) });
    renderWithQuery(<SubscriptionsMonthWidget formatAmount={money} />);

    expect(await screen.findByText('Vendor 4')).toBeInTheDocument();
    expect(screen.queryByText('Vendor 5')).toBeNull();
  });

  it('shows the empty state when nothing is charged this month', async () => {
    apiGet.mockResolvedValue({
      data: status({ paidAmount: 0, paidCount: 0, unpaidAmount: 0, unpaidCount: 0, items: [] }),
    });
    renderWithQuery(<SubscriptionsMonthWidget formatAmount={money} />);

    expect(await screen.findByText('emptyDescription')).toBeInTheDocument();
    expect(screen.queryByTestId('donut')).toBeNull();
  });

  it('says how soon this week’s charges are, in the month under way only', async () => {
    // Three days before Example Cloud charges on Oct 28.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 25, 12));
    serve(status(), summary());
    const { unmount } = renderWithQuery(
      <OverviewMonthProvider value={MONTH}>
        <SubscriptionsMonthWidget formatAmount={money} />
      </OverviewMonthProvider>,
    );

    const row = await screen.findByRole('link', { name: /Example Cloud/ });
    expect(row).toHaveTextContent('Oct 28 · in 3 days');
    expect(screen.getByRole('link', { name: /ACME Music/ })).not.toHaveTextContent('in ');

    unmount();
    vi.setSystemTime(new Date(2026, 10, 25, 12));
    renderWithQuery(
      <OverviewMonthProvider value={MONTH}>
        <SubscriptionsMonthWidget formatAmount={money} />
      </OverviewMonthProvider>,
    );
    const past = await screen.findByRole('link', { name: /Example Cloud/ });
    expect(past).toHaveTextContent('Oct 28');
    expect(past).not.toHaveTextContent('·');
  });

  it('adds what subscriptions cost a month and the flags from the summary', async () => {
    serve(status(), summary());
    renderWithQuery(<SubscriptionsMonthWidget formatAmount={money} />);

    expect(await screen.findByText('subscriptionsMonthly')).toBeInTheDocument();
    // The chip leads to the subscriptions it is about, ringed.
    expect(screen.getByText('priceChanges').closest('a')).toHaveAttribute(
      'href',
      '/subscriptions?focus=price-changed',
    );
    expect(screen.queryByText('duplicates')).toBeNull();
  });

  it('leaves the cost and the flags out when there is nothing to say', async () => {
    serve(status(), summary({ totalMonthlyCost: 0, priceChangeCount: 0 }));
    renderWithQuery(<SubscriptionsMonthWidget formatAmount={money} />);

    expect(await screen.findByText('Example Cloud')).toBeInTheDocument();
    await waitFor(() =>
      expect(apiGet).toHaveBeenCalledWith('/subscriptions/summary', expect.anything()),
    );
    expect(screen.queryByText('subscriptionsMonthly')).toBeNull();
    expect(screen.queryByText('priceChanges')).toBeNull();
  });
});
