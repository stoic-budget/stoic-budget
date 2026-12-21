// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectRateLink } from '@/app/test/rate-link';
import { SpentTile } from '../SpentTile';
import type { LeftToSpend } from '../use-left-to-spend';

const left = vi.hoisted(() => ({ value: null as LeftToSpend | null }));

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    leftToSpendNoRate: { value: 'No rate for' },
    spentInBudgetsLabel: { value: 'Spent in budgets' },
    budgetedLabel: { value: 'Budgeted' },
    budgetedUntilLabel: { value: 'Until' },
    refundedInSpendingLabel: { value: 'Money in filed under spending' },
  }),
  useLocale: () => ({ locale: 'en' }),
}));
vi.mock('../use-left-to-spend', () => ({
  useLeftToSpend: () => ({ loaded: true, left: left.value }),
}));

const unrated: LeftToSpend = {
  month: '2026-09',
  budgeted: true,
  currency: 'EUR',
  allowed: null,
  spent: null,
  left: null,
  unconverted: ['XTS'],
};

const renderTile = (refunded?: string) =>
  render(
    <SpentTile
      refunded={refunded}
      month="2026-09"
      label="Spent"
      leftLabel="Left"
      value="€130"
      href="/statements"
      details={[
        { label: 'Avg per day', value: '€4' },
        { label: 'Biggest day', value: '€60', plain: true },
      ]}
    />,
  );

const rated: LeftToSpend = {
  month: '2026-09',
  budgeted: true,
  currency: 'EUR',
  allowed: 1060,
  spent: 850,
  left: 210,
  periodEnd: '2026-09-30',
  unconverted: [],
};

describe('SpentTile', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 8, 12, 10));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('says what the figure is left of and until when', () => {
    left.value = rated;
    renderTile();

    expect(screen.getByText('Budgeted').nextSibling?.textContent).toContain('1,060');
    expect(screen.getByText('Until').nextSibling?.textContent).toMatch(/30/);
  });

  it("names the pay period's last day, not the calendar month's", () => {
    left.value = { ...rated, month: '2026-11', periodEnd: '2026-11-24' };
    renderTile();

    expect(screen.getByText('Until').nextSibling?.textContent).toMatch(/24/);
  });

  it('names no total while a currency has no rate', () => {
    left.value = unrated;
    renderTile();

    expect(screen.queryByText('Budgeted')).toBeNull();
  });

  it('leads to the rates page while a currency has no rate', () => {
    left.value = unrated;
    renderTile();

    expectRateLink();
  });

  it("names today, not the budget period's last day still ahead, as the day a rate is needed", () => {
    left.value = { ...unrated, missing: [{ currency: 'XTS', firstDay: '2026-09-30' }] };
    renderTile();

    expectRateLink('2026-09-12');
  });

  it('keeps a past day a rate is missing for', () => {
    left.value = { ...unrated, missing: [{ currency: 'XTS', firstDay: '2026-09-03' }] };
    renderTile();

    expectRateLink('2026-09-03');
  });

  it('shows only figures about the budgets once a budget covers the month', () => {
    left.value = { ...unrated, allowed: 200, spent: 80, left: 120, unconverted: [] };
    renderTile();

    expect(screen.getByText('Spent in budgets')).toBeInTheDocument();
    expect(screen.getByText(/^€80(\.00)?$/)).toBeInTheDocument();
    // All spending (the €130, its average and biggest day) is not about the budgets.
    expect(screen.queryByText('€130')).not.toBeInTheDocument();
    expect(screen.queryByText('Avg per day')).not.toBeInTheDocument();
    expect(screen.queryByText('Biggest day')).not.toBeInTheDocument();
  });

  it('stays the spending tile while no budget covers the month', () => {
    left.value = { ...unrated, budgeted: false, unconverted: [] };
    renderTile();

    expect(screen.getByText('€130')).toBeInTheDocument();
    expect(screen.getByText('Avg per day')).toBeInTheDocument();
    expect(screen.queryByText('Spent in budgets')).not.toBeInTheDocument();
  });

  it('names the money in filed under spending when it took spending below zero', () => {
    left.value = { ...unrated, budgeted: false };
    renderTile('£2,200');

    expect(screen.getByText('Money in filed under spending')).toBeTruthy();
    expect(screen.getByText('£2,200')).toBeTruthy();
  });

  it('says nothing about it when no money came back', () => {
    left.value = { ...unrated, budgeted: false };
    renderTile();

    expect(screen.queryByText('Money in filed under spending')).toBeNull();
  });
});
