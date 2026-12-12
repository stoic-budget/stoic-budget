// @vitest-environment jsdom
import { expectRateLink } from '@/app/test/rate-link';
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { wholeLine } from '@/app/components/dashboard/__tests__/whole-line';
import type { PayPeriodContext } from '@/app/lib/contracts';
import { SectionSpanProvider } from '@/app/components/dashboard/section-span';
import { budgetItem, categoryRef } from '@/app/test/fixtures/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { dayKeyIn } from '../../budgets/helpers/left-per-day';
import { BudgetSummaryWidget, budgetTone } from './BudgetSummaryWidget';

const apiGet = vi.hoisted(() => vi.fn());
const appLocale = vi.hoisted(() => ({ current: 'en' }));
const payPeriods = vi.hoisted(() => ({ context: undefined as PayPeriodContext | undefined }));

vi.mock('@/app/lib/api', () => ({ default: { get: apiGet }, apiBaseUrl: '/api/v1' }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/hooks/usePayPeriods', () => ({
  usePayPeriods: () => ({ data: undefined, context: payPeriods.context }),
}));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import(
    '@/app/components/dashboard/__tests__/intlayer-mock'
  );
  return {
    useIntlayer: () =>
      autoDictionary({
        spentOfLimit: value('{{spent}} of {{limit}}'),
        left: value('{{amount}} left'),
        over: value('{{amount}} over'),
        notCountedRates: value('Not counted: {{currencies}}'),
      }),
    useLocale: () => ({ locale: appLocale.current }),
  };
});
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const BUDGETS = Array.from({ length: 7 }, (_, index) =>
  budgetItem({
    id: `b-${index}`,
    name: `Budget ${index}`,
    // The widget names a budget by its category.
    category: categoryRef({ id: `c-${index}`, name: `Budget ${index}` }),
    currency: 'USD',
    limitAmount: '100.00',
    spentAmount: index === 0 ? 130 : 40,
    percentUsed: index === 0 ? 130 : 40 - index,
  }),
);

const now = new Date();
const THIS_MONTH = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

describe('BudgetSummaryWidget', () => {
  beforeEach(() => {
    appLocale.current = 'en';
    payPeriods.context = undefined;
    apiGet.mockReset();
    apiGet.mockImplementation(async () => ({ data: BUDGETS }));
  });

  it('shows the five most used at half width, with percentages only', async () => {
    renderWithQuery(
      <SectionSpanProvider value={6}>
        <BudgetSummaryWidget month={THIS_MONTH} monthLabel="This month" />
      </SectionSpanProvider>,
    );

    expect(await screen.findAllByText(/^Budget \d$/)).toHaveLength(5);
    expect(screen.queryByText(/ of /)).not.toBeInTheDocument();
  });

  it('shows every budget, with spent against the limit and what is left or over, at full width', async () => {
    renderWithQuery(
      <SectionSpanProvider value={12}>
        <BudgetSummaryWidget month={THIS_MONTH} monthLabel="This month" />
      </SectionSpanProvider>,
    );

    expect(await screen.findAllByText(/^Budget \d$/)).toHaveLength(7);
    expect(screen.getByText(wholeLine('$130.00 of $100.00'))).toBeInTheDocument();
    expect(screen.getByText(wholeLine('$30.00 over'))).toBeInTheDocument();
    expect(screen.getAllByText(wholeLine('$60.00 left'))).toHaveLength(6);
  });

  it('names the currency behind a dash and offers its first missing day', async () => {
    apiGet.mockImplementation(async () => ({
      data: [
        budgetItem({
          id: 'b-x',
          name: 'Budget 0',
          category: categoryRef({ id: 'c-x', name: 'Budget 0' }),
          spentAmount: null,
          percentUsed: null,
          missing: [{ currency: 'XTS', firstDay: '2026-03-04' }],
        }),
      ],
    }));
    renderWithQuery(<BudgetSummaryWidget month={THIS_MONTH} monthLabel="This month" />);

    expect(await screen.findByRole('status')).toHaveTextContent('XTS');
    expectRateLink('2026-03-04');
  });

  it("asks for this month on the reader's today, sharing the budgets page cache", async () => {
    renderWithQuery(<BudgetSummaryWidget month={THIS_MONTH} monthLabel="This month" />);

    await screen.findAllByText(/^Budget \d$/);
    // The reader's own day, not the server's clock, as the budgets page asks.
    expect(apiGet).toHaveBeenCalledWith(
      '/budgets',
      expect.objectContaining({ params: { date: dayKeyIn(new Date()) } }),
    );
  });

  it('measures another month on its last day', async () => {
    renderWithQuery(<BudgetSummaryWidget month="2024-02" monthLabel="February 2024" />);

    await screen.findAllByText(/^Budget \d$/);
    expect(apiGet).toHaveBeenCalledWith(
      '/budgets',
      expect.objectContaining({ params: { date: '2024-02-29' } }),
    );
    expect(screen.getByText('February 2024')).toBeInTheDocument();
  });

  it("measures another month on the last day of the workspace's month of that name", async () => {
    // Day 25: "December 2024" runs 25 Nov – 24 Dec; 31 December is already in "January".
    payPeriods.context = { monthStart: { kind: 'day', day: 25 } };
    renderWithQuery(<BudgetSummaryWidget month="2024-12" monthLabel="25 Nov – 24 Dec" />);

    await screen.findAllByText(/^Budget \d$/);
    expect(apiGet).toHaveBeenCalledWith(
      '/budgets',
      expect.objectContaining({ params: { date: '2024-12-24' } }),
    );
  });

  it("names a budget by its category in the reader's language", async () => {
    appLocale.current = 'ru';
    apiGet.mockImplementation(async () => ({
      data: [
        budgetItem({
          id: 'b-ads',
          name: 'Ads budget',
          category: categoryRef({ id: 'c-ads', name: 'Advertising' }),
          currency: 'USD',
          percentUsed: 10,
        }),
      ],
    }));
    renderWithQuery(<BudgetSummaryWidget month={THIS_MONTH} monthLabel="This month" />);

    expect(await screen.findByText('Реклама')).toBeInTheDocument();
    expect(screen.queryByText('Advertising')).not.toBeInTheDocument();
  });
});

describe('budgetTone', () => {
  it('keeps colour for what needs acting on: the last tenth, then past the limit', () => {
    expect(budgetTone(0)).toBe('calm');
    expect(budgetTone(88)).toBe('calm');
    expect(budgetTone(90)).toBe('near');
    expect(budgetTone(100)).toBe('near');
    expect(budgetTone(105)).toBe('over');
  });
});
