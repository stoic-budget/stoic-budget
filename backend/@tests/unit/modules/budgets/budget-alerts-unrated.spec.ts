import type { Budget } from '@/entities/budget.entity';
import { alertCurrentPeriod, alertPastPeriods } from '@/modules/budgets/budget-alerts';

const budget = {
  id: 'b-1',
  workspaceId: 'w-1',
  name: 'Example Groceries',
  categoryId: 'c-1',
  limitAmount: '100',
  currency: 'EUR',
  periodType: 'monthly',
} as unknown as Budget;
const period = { start: new Date(2026, 10, 1), end: new Date(2026, 10, 30) };

function deps() {
  const query = vi.fn().mockResolvedValue([]);
  const update = vi.fn().mockResolvedValue({ affected: 1 });
  return {
    budgets: { update, manager: { query } } as never,
    notifications: { createForWorkspaceMembers: vi.fn() } as never,
    events: { emit: vi.fn() } as never,
    update,
    query,
  };
}

describe('budget alerts with a figure that has no rate', () => {
  it('sends nothing and claims nothing for the current period', async () => {
    const d = deps();
    await alertCurrentPeriod(d, budget, { spentAmount: null, percentUsed: null }, period);
    expect(d.update).not.toHaveBeenCalled();
    expect((d.notifications as any).createForWorkspaceMembers).not.toHaveBeenCalled();
    expect((d.events as any).emit).not.toHaveBeenCalled();
  });

  it('sends nothing and claims nothing for a past period', async () => {
    const d = deps();
    await alertPastPeriods(d, budget, [
      { period, measured: { spentAmount: null, percentUsed: null } },
    ]);
    expect(d.query).not.toHaveBeenCalled();
    expect((d.notifications as any).createForWorkspaceMembers).not.toHaveBeenCalled();
  });
});
