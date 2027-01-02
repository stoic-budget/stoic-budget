import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OverviewMonthProvider } from '@/app/components/dashboard/overview-month';
import { localToday } from '@/app/lib/local-today';
import type { Goal } from '../hooks/useGoals';
import { GoalCard } from './GoalCard';

// The present month, fixed, so March 2020 is another one.
vi.mock('@/app/components/dashboard/use-period-label', () => ({
  usePresentPeriod: () => ({ current: '2026-12' }),
}));
vi.mock('@/app/i18n', () => ({ useIntlayer: () => ({}), useLocale: () => ({ locale: 'en' }) }));

const goal = (overrides: Partial<Goal> = {}): Goal => ({
  id: 'goal-1',
  name: 'Studio camera',
  targetAmount: 2400,
  currency: 'EUR',
  targetDate: '2026-12-01',
  currentAmount: 2387.4,
  remaining: 12.6,
  percent: 99.48,
  isReached: false,
  completedAt: null,
  cover: null,
  account: null,
  ...overrides,
});

const labels = {
  reached: 'Reached',
  remaining: 'to go',
  deadline: 'Deadline: {date}',
  deadlinePassed: 'Deadline passed: {date}',
};

const show = (overrides?: Partial<Goal>) =>
  render(
    <GoalCard goal={goal(overrides)} locale="en" labels={labels} />,
  ).container.textContent;

describe('GoalCard', () => {
  it('shows whole amounts that still add up to the goal', () => {
    const text = show();

    expect(text).toContain('€2,387 / €2,400');
    expect(text).toContain('€13 to go');
  });

  it('keeps the cents of a small goal', () => {
    const text = show({ targetAmount: 60, currentAmount: 47.4, remaining: 12.6, percent: 79 });

    expect(text).toContain('€47.40 / €60');
    expect(text).toContain('€12.60 to go');
  });

  it('names the progress bar after the goal', () => {
    show();

    expect(screen.getByRole('progressbar', { name: 'Studio camera' })).toBeInTheDocument();
  });

  it('says the date is the deadline, written as the reader does', () => {
    show({ targetDate: '2099-12-01' });

    expect(screen.getByText('Deadline: December 1, 2099')).toBeInTheDocument();
  });

  it('says a deadline has passed, unless the goal was reached or the day is today', () => {
    expect(show({ targetDate: '2020-12-01' })).toContain('Deadline passed: December 1, 2020');
    expect(show({ targetDate: '2020-12-02', isReached: true })).toContain(
      'Deadline: December 2, 2020',
    );
    expect(show({ targetDate: localToday() })).not.toContain('passed');
    expect(show({ targetDate: '2020-12-03', percent: null })).not.toContain('passed');
  });

  it('never rounds an unfinished goal up to 100%', () => {
    expect(show({ percent: 99.9 })).toContain('99%');
    // The server rounds to two digits, so 199,995 of 200,000 arrives as 100.
    expect(show({ percent: 100 })).not.toContain('100%');
  });

  it('shows dashes, not zeros, when the followed account has no rate', () => {
    const text = show({ currentAmount: null, remaining: null, percent: null });

    expect(text).not.toContain('€0');
    expect(text).not.toContain('0%');
    expect(text).toContain('—');
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it("does not call a deadline passed on another month's card", () => {
    const { container } = render(
      <OverviewMonthProvider value="2020-03">
        <GoalCard goal={goal({ targetDate: '2020-12-01' })} locale="en" labels={labels} />
      </OverviewMonthProvider>,
    );

    expect(container.textContent).toContain('Deadline: December 1, 2020');
  });

  it('holds its buttons in the box the touch-screen hit areas are written for', () => {
    const { container } = render(
      <GoalCard
        goal={goal()}
        locale="en"
        labels={labels}
        actions={<button type="button">Edit</button>}
      />,
    );

    // _touch.scss grows `.seneca-goal-card__actions > .MuiButton-root` to 44px on phones.
    const actions = container.querySelector('.seneca-goal-card__actions');
    expect(actions?.textContent).toBe('Edit');
  });
});
