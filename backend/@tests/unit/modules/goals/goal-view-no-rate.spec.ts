import { describe, expect, it } from 'vitest';
import { toProgress } from '../../../../src/modules/goals/goal-view.util';

const goal = {
  id: 'g-1',
  name: 'Trip fund',
  targetAmount: '1000',
  currency: 'USD',
  targetDate: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  coverPreset: null,
  coverFile: null,
} as never;

const account = (status: 'following' | 'no_rate') =>
  ({ id: 'w-1', name: 'Savings', currency: 'XTS', balance: 500, status }) as never;

describe('a goal following an account with no rate to its currency', () => {
  it('has no progress, no remainder and is not reached, instead of reading 0', () => {
    const view = toProgress(goal, { amount: 0, account: account('no_rate'), since: null });

    expect(view).toMatchObject({
      currentAmount: null,
      remaining: null,
      percent: null,
      isReached: false,
    });
  });

  it('counts the rest as before', () => {
    const view = toProgress(goal, { amount: 250, account: account('following'), since: null });

    expect(view).toMatchObject({ currentAmount: 250, remaining: 750, percent: 25, isReached: false });
  });
});
