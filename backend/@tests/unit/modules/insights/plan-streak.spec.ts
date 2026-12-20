import { planStreak } from '@/modules/insights/stoic/plan-streak';
import { leisureHeavy, month, onPlan } from './stoic-fixtures';

describe('planStreak', () => {
  it('counts whole months within the plan and leaves the running month out', () => {
    const months = [month(0, leisureHeavy), month(1, onPlan), month(2, onPlan), month(3, onPlan)];
    expect(planStreak(months)).toBe(3);
  });

  it('stops at the first month that went over', () => {
    const months = [month(0, onPlan), month(1, onPlan), month(2, leisureHeavy), month(3, onPlan)];
    expect(planStreak(months)).toBe(1);
  });

  it('stops at a month with no spending to judge', () => {
    const months = [month(0, onPlan), month(1, onPlan), month(2, {}), month(3, onPlan)];
    expect(planStreak(months)).toBe(1);
  });

  it('is 0 with no months at all', () => {
    expect(planStreak([])).toBe(0);
  });
});
