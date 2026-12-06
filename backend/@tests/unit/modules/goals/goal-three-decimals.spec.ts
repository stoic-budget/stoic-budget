import type { Goal } from '@/entities/goal.entity';
import { toProgress } from '@/modules/goals/goal-view.util';

const goal = (currency: string, targetAmount: number) =>
  ({ id: 'goal-1', name: 'Acme trip', targetAmount, currency }) as Goal;

describe('goal progress in the digits of its currency', () => {
  it('is reached by the exact amount in fils', () => {
    expect(toProgress(goal('KWD', 10.004), { amount: 10.004 } as never)).toMatchObject({
      currentAmount: 10.004,
      remaining: 0,
      isReached: true,
    });
  });

  it('leaves a two-decimal currency as it was', () => {
    expect(toProgress(goal('EUR', 20), { amount: 10.004 } as never)).toMatchObject({
      currentAmount: 10,
      remaining: 10,
      isReached: false,
    });
  });
});
