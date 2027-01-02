// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { HabitsCard } from './HabitsCard';
import { SectionSpanProvider } from './section-span';

vi.mock('@/app/(main)/subscriptions/habits/hooks/useHabits', () => ({
  useHabits: () => ({
    data: Array.from({ length: 7 }, (_, index) => ({
      id: `habit-${index}`,
      name: `Habit ${index}`,
      icon: null,
      currency: 'EUR',
      daysSince: 2,
      averageMonth: 10,
      thisMonth: 5,
    })),
  }),
}));
vi.mock('@/app/(main)/subscriptions/habits/habit-missing', () => ({
  habitMissingRates: () => [],
}));

describe('HabitsCard', () => {
  it.each([
    [6, 5],
    [12, 7],
  ])('at %i columns lists %i of seven habits', (span, shown) => {
    renderWithQuery(
      <SectionSpanProvider value={span}>
        <HabitsCard />
      </SectionSpanProvider>,
    );

    expect(screen.getAllByText(/^Habit \d$/)).toHaveLength(shown);
  });
});
