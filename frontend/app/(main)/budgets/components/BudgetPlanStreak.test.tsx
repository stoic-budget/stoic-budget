import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BudgetPlanStreak } from './BudgetPlanStreak';

const streak = vi.hoisted(() => ({ months: 0 }));

vi.mock('../hooks/usePlanStreak', () => ({ usePlanStreak: () => streak.months }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ label: { value: 'In a row within your plan:' } }),
  useLocale: () => ({ locale: 'en' }),
}));

describe('BudgetPlanStreak', () => {
  beforeEach(() => {
    streak.months = 0;
  });

  it('says how many months the plan held once there are two or more', () => {
    streak.months = 3;
    render(<BudgetPlanStreak />);

    expect(screen.getByText('In a row within your plan: 3 months')).toBeInTheDocument();
  });

  it.each([0, 1])('says nothing for a streak of %i', months => {
    streak.months = months;
    const { container } = render(<BudgetPlanStreak />);

    expect(container).toBeEmptyDOMElement();
  });
});
