import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Goal } from '../hooks/useGoals';
import { GoalCard } from './GoalCard';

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
  cover: null,
  account: null,
  ...overrides,
});

const show = (overrides?: Partial<Goal>) =>
  render(
    <GoalCard goal={goal(overrides)} locale="en" labels={{ reached: 'Reached', remaining: 'to go' }} />,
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

  it('writes the target date as the reader does', () => {
    show();

    expect(screen.getByText('December 1, 2026')).toBeInTheDocument();
    expect(screen.queryByText('2026-12-01')).toBeNull();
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
});
