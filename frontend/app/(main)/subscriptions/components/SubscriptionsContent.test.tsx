import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  SubscriptionChargeCalendar,
  SubscriptionItem,
  SubscriptionSummary,
} from '../hooks/useSubscriptionsPage';
import { normalizeSubscription } from '../hooks/useSubscriptionsPage';
import { categoryRef, subscriptionRow } from '@/app/test/fixtures/contracts';
import { SubscriptionsContent } from './SubscriptionsContent';

const appLocale = vi.hoisted(() => ({ current: 'en' }));
vi.mock('@/app/i18n', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/i18n')>()),
  useLocale: () => ({ locale: appLocale.current }),
}));

// The workspace's month rule (Settings → Start of the month): the calendar month here.
vi.mock('@/app/hooks/usePayPeriods', () => ({
  usePayPeriods: () => ({ data: undefined, context: undefined }),
}));
// The summary as the page's other parts read it: currencies without a rate (#787).
const summaryRates = vi.hoisted(() => ({
  missing: undefined as string[] | undefined,
  calendarMissing: undefined as string[] | undefined,
}));
vi.mock('../hooks/useSubscriptionSummary', () => ({
  useSubscriptionSummary: () => ({ data: { missingRates: summaryRates.missing } }),
}));
vi.mock('../hooks/useSubscriptionCalendar', () => ({
  useSubscriptionCalendar: () => ({ data: { missingRates: summaryRates.calendarMissing } }),
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('./SubscriptionFormDrawer', () => ({ SubscriptionFormDrawer: () => null }));
// What the desktop row hands the details drawer (its own test renders the drawer).
const drawer = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock('./SubscriptionDetailsDrawer', () => ({
  SubscriptionDetailsDrawer: (props: Record<string, unknown>) => {
    drawer.props = props;
    return null;
  },
}));
vi.mock('./SubscriptionChargeCalendar', () => ({
  SubscriptionChargeCalendar: () => <div data-testid="charge-calendar" />,
}));

const subscription: SubscriptionItem = {
  ...normalizeSubscription(
    subscriptionRow({ id: 'sub-1', vendorName: 'Claude' }),
  ),
  amount: 100,
  riskStatus: 'price_changed',
  nextChargeDate: '2026-08-20',
  lastChargeDate: '2026-07-20',
};

const summary: SubscriptionSummary = {
  totalMonthlyCost: 100,
  activeCount: 1,
  upcomingCount: 1,
  upcoming30DaysCount: 1,
  upcoming30DaysAmount: 0,
  priceChangeCount: 1,
  priceChangeYearlyEffect: 0,
  duplicateCount: 0,
  overdueReviewCount: 0,
  realizedAnnualSavings: 0,
};

const EMPTY: SubscriptionSummary = {
  totalMonthlyCost: 0,
  activeCount: 0,
  upcomingCount: 0,
  upcoming30DaysCount: 0,
  upcoming30DaysAmount: 0,
  priceChangeCount: 0,
  priceChangeYearlyEffect: 0,
  duplicateCount: 0,
  overdueReviewCount: 0,
  realizedAnnualSavings: 0,
};

const emptyCalendar: SubscriptionChargeCalendar = {
  currency: 'USD',
  months: [],
  monthTotals: [],
  rows: [],
};

const filledCalendar: SubscriptionChargeCalendar = {
  currency: 'USD',
  months: ['2026-09'],
  monthTotals: [100],
  rows: [{ subscriptionId: 'sub-1', vendorName: 'Claude', vendorDomain: null, amounts: [100] }],
};

type ContentOverrides = {
  summary?: Partial<SubscriptionSummary>;
  chargeCalendar?: SubscriptionChargeCalendar;
  subscriptions?: SubscriptionItem[];
  workspaceMembers?: Array<{ id: string; name?: string | null; email?: string | null }>;
  statusFilter?: string;
  recordUsage?: (id: string) => Promise<void>;
  createSinkingFund?: (id: string) => Promise<void>;
};

const renderContent = (overrides: ContentOverrides = {}) => render(contentElement(overrides));

const contentElement = (overrides: ContentOverrides = {}) =>
  (
    <SubscriptionsContent
      subscriptions={overrides.subscriptions ?? [subscription]}
      summary={{ ...summary, ...overrides.summary }}
      chargeCalendar={overrides.chargeCalendar ?? emptyCalendar}
      workspaceCurrency="USD"
      workspaceMembers={overrides.workspaceMembers ?? []}
      isPending={false}
      isFetching={false}
      error={null}
      statusFilter={overrides.statusFilter ?? 'all'}
      setStatusFilter={vi.fn()}
      dialogOpen={false}
      editingSubscription={null}
      formData={{
        vendorName: '',
        amount: '',
        frequency: 'monthly',
        currency: 'USD',
        categoryId: '',
        nextChargeDate: '',
        vendorDomain: '',
        budgetId: '',
        payments: [],
      }}
      setFormData={vi.fn()}
      saving={false}
      openCreate={vi.fn()}
      invalidate={vi.fn(async () => undefined)}
      openEdit={vi.fn()}
      closeDialog={vi.fn()}
      handleSave={vi.fn()}
      handleDelete={vi.fn()}
      handleConfirm={vi.fn()}
      handleDismiss={vi.fn()}
      recordDecision={vi.fn(async () => undefined)}
      setStatus={vi.fn(async () => undefined)}
      recordUsage={overrides.recordUsage}
      createSinkingFund={overrides.createSinkingFund}
    />
  );

describe('SubscriptionsContent', () => {
  beforeEach(() => {
    appLocale.current = 'en';
    summaryRates.missing = undefined;
    summaryRates.calendarMissing = undefined;
  });

  it('says under the title which currencies count at face value for want of a rate (#787)', () => {
    summaryRates.missing = ['XTS'];
    renderContent();

    expect(screen.getByRole('status')).toHaveTextContent('XTS');
  });

  it('names a bill currency from the calendar too, each currency once (#787)', () => {
    summaryRates.missing = ['XTS'];
    summaryRates.calendarMissing = ['XAU', 'XTS'];
    renderContent();

    const text = screen.getByRole('status').textContent ?? '';
    expect(text).toContain('XAU, XTS');
    expect(text.match(/XTS/g)).toHaveLength(1);
  });

  it('says nothing about rates when every currency has one', () => {
    renderContent();

    expect(screen.queryByText(/XTS/)).toBeNull();
  });

  it('shows the management KPIs and a desktop subscription row', () => {
    renderContent();

    expect(screen.getByText('Price changes')).toBeInTheDocument();
    expect(screen.getAllByText('Claude')).not.toHaveLength(0);
  });

  it('names the owner from the member list, since a row carries only the user id', () => {
    renderContent({
      subscriptions: [{ ...subscription, ownerId: 'user-2' }],
      workspaceMembers: [{ id: 'user-2', name: 'Ana', email: 'ana@example.com' }],
    });

    expect(screen.getByRole('cell', { name: 'Ana' })).toBeInTheDocument();
  });

  it('labels the vendor icon so the row is readable without the logo', () => {
    renderContent();

    expect(screen.getAllByRole('img', { name: 'Claude' })).not.toHaveLength(0);
  });

  it('names every filter and row button for a screen reader', () => {
    renderContent();

    // Three filters: owner, category and risk.
    const filters = screen.getAllByRole('combobox');
    expect(filters).toHaveLength(3);
    for (const filter of filters) {
      expect(filter).toHaveAccessibleName();
    }
    const row = screen.getByRole('table').querySelector('tbody tr') as HTMLElement;
    for (const button of within(row).getAllByRole('button')) {
      expect(button).toHaveAccessibleName();
    }
  });

  it('hides the charge calendar for a workspace with few subscriptions', () => {
    renderContent({ chargeCalendar: filledCalendar });

    expect(screen.queryByText('Upcoming charges')).not.toBeInTheDocument();
  });

  it('hides the charge calendar when the workspace is big but has no charges ahead', () => {
    renderContent({ summary: { activeCount: 5 } });

    expect(screen.queryByText('Upcoming charges')).not.toBeInTheDocument();
  });

  it('switches to the charge calendar once the workspace has enough subscriptions', async () => {
    renderContent({ summary: { activeCount: 5 }, chargeCalendar: filledCalendar });

    expect(screen.queryByTestId('charge-calendar')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Upcoming charges' }));
    // The matrix loads as its own chunk, so it arrives a tick later.
    expect(await screen.findByTestId('charge-calendar')).toBeInTheDocument();
  });

  it('puts a subscription whose price changed in the group the dashboard chip rings', () => {
    renderContent({
      subscriptions: [
        { ...subscription, id: 'sub-changed', riskStatus: 'price_changed' },
        { ...subscription, id: 'sub-steady', vendorName: 'Example Cloud', riskStatus: 'none' },
      ],
    });

    const tagged = document.querySelectorAll('tr[data-attention-group~="price-changed"]');
    expect(Array.from(tagged).map(row => row.getAttribute('data-attention'))).toEqual([
      'subscription:sub-changed',
    ]);
  });

  it('shows what is due in 30 days with the number of charges under it', () => {
    renderContent({ summary: { activeCount: 2, upcoming30DaysCount: 3, upcoming30DaysAmount: 47 } });

    const card = screen.getByText('Due in 30 days').closest('.MuiCard-root') as HTMLElement;
    expect(card).toHaveTextContent('47 USD');
    expect(within(card).getByText('Charges: 3')).toBeInTheDocument();
  });

  it('shows price changes as a count with the signed yearly effect under it', () => {
    renderContent({ summary: { priceChangeCount: 2, priceChangeYearlyEffect: -120 } });

    const card = screen.getByText('Price changes').closest('.MuiCard-root') as HTMLElement;
    expect(within(card).getByText('2')).toBeInTheDocument();
    expect(card).toHaveTextContent(/−\s?(USD\s?120|\$120|120\s?USD).* a year/);
  });

  it('tells an empty workspace there is nothing yet, with dashes for the summary and no filters', () => {
    renderContent({ subscriptions: [], summary: EMPTY });

    expect(screen.getByRole('heading', { name: 'No subscriptions yet' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Search subscriptions')).not.toBeVisible();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(6);
    // The empty state's button leads; the toolbar's steps back to outlined.
    const addButtons = screen.getAllByRole('button', { name: /Add subscription/ });
    expect(addButtons.map(button => button.className.includes('MuiButton-contained'))).toEqual([
      false,
      true,
    ]);
  });

  it('shows dashes on every tab while the workspace has nothing to summarise', () => {
    renderContent({ subscriptions: [], summary: EMPTY, statusFilter: 'detected' });

    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(6);
    expect(screen.queryByText('0 USD')).toBeNull();
    expect(screen.queryByText('0')).toBeNull();
  });

  it("keeps the workspace's real figures on a tab that happens to be empty", () => {
    renderContent({ subscriptions: [], statusFilter: 'detected' });

    expect(screen.queryByText('—')).toBeNull();
  });

  it('says "No matches" with a way back when the filters hide every row', () => {
    renderContent();
    fireEvent.change(screen.getByLabelText('Search subscriptions'), {
      target: { value: 'nothing like this' },
    });

    expect(screen.getByRole('heading', { name: 'No matches' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.queryByRole('heading', { name: 'No matches' })).toBeNull();
    expect(screen.getAllByText('Claude')).not.toHaveLength(0);
  });

  it("lists category filters in the reader's language and still filters by the stored name", () => {
    appLocale.current = 'ru';
    const advertising = categoryRef({
      id: 'c-ads',
      name: 'Advertising',
      isSystem: true,
      source: 'system',
    });
    renderContent({
      subscriptions: [
        { ...subscription, categoryId: advertising.id, category: advertising },
        { ...subscription, id: 'sub-2', vendorName: 'Adobe' },
      ],
    });
    const trigger = screen
      .getAllByRole('combobox')
      .find(element => element.textContent === 'All categories');
    if (!trigger) throw new Error('no category filter');

    fireEvent.mouseDown(trigger);
    expect(screen.queryByRole('option', { name: 'Advertising' })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: 'Реклама' }));

    expect(trigger).toHaveTextContent('Реклама');
    expect(screen.getAllByText('Claude')).not.toHaveLength(0);
    expect(screen.queryByText('Adobe')).toBeNull();
  });

  it('gives the desktop drawer "Used it" and "Set aside", on the row as the list has it now (#1368)', () => {
    const recordUsage = vi.fn(async () => undefined);
    const createSinkingFund = vi.fn(async () => undefined);
    const { rerender } = renderContent({ recordUsage, createSinkingFund });

    const table = screen.getByRole('table');
    fireEvent.click(within(table).getByRole('button', { name: 'Claude' }));

    expect(drawer.props?.subscription).toMatchObject({ id: 'sub-1' });
    expect(drawer.props?.onUse).toBe(recordUsage);
    expect(drawer.props?.onSinkingFund).toBe(createSinkingFund);

    // A tap refetches the list: the open drawer shows the new count, not the row it opened with.
    const tapped = { ...subscription, usageCount: 3, costPerUse: 33 };
    rerender(contentElement({ recordUsage, createSinkingFund, subscriptions: [tapped] }));
    expect(drawer.props?.subscription).toMatchObject({ usageCount: 3, costPerUse: 33 });
  });

  it('opens a subscription’s details from the keyboard: its name is a button', () => {
    renderContent();

    expect(screen.getAllByRole('button', { name: 'Claude' }).length).toBeGreaterThan(0);
  });
});
