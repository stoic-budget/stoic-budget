import { BudgetPeriodType, BudgetRolloverMode } from '@/entities/budget.entity';
import { measurePeriods } from '@/modules/budgets/budget-history';

/** Many budgets' periods from one spending query (#663 risk re-check: a backfill must scale). */
describe('measurePeriods', () => {
  const query = (rows: unknown[]) => {
    const builder = {
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockResolvedValue(rows),
    };
    return { createQueryBuilder: vi.fn(() => builder) };
  };
  const budget = (id: string, categoryId: string, rolloverMode: BudgetRolloverMode) =>
    ({
      id,
      categoryId,
      currency: 'USD',
      limitAmount: 100,
      periodType: BudgetPeriodType.MONTHLY,
      rolloverMode,
    }) as never;
  const march = { start: new Date(2026, 2, 1), end: new Date(2026, 2, 31) };
  const april = { start: new Date(2026, 3, 1), end: new Date(2026, 3, 30) };

  it('measures every budget from one query, carrying an overspend into the next period', async () => {
    const transactions = query([
      { date: '2026-03-10', currency: 'USD', categoryId: 'food', each: '150', count: '1' },
      { date: '2026-04-02', currency: 'USD', categoryId: 'food', each: '20', count: '1' },
      { date: '2026-04-03', currency: 'USD', categoryId: 'fuel', each: '120', count: '1' },
    ]);

    const figures = await measurePeriods({ transactions: transactions as never }, 'ws-1', [
      { budget: budget('carry', 'food', BudgetRolloverMode.CARRY), family: ['food'], periods: [march, april] },
      { budget: budget('plain', 'fuel', BudgetRolloverMode.NONE), family: ['fuel'], periods: [april] },
    ]);

    expect(transactions.createQueryBuilder).toHaveBeenCalledTimes(1);
    expect(figures.get('carry')?.map(f => [f.spent, f.available, f.percentUsed])).toEqual([
      [150, 100, 150],
      // 100 less the 50 overspent in March.
      [20, 50, 40],
    ]);
    expect(figures.get('plain')?.map(f => [f.spent, f.available, f.percentUsed])).toEqual([[120, 100, 120]]);
  });

  it('leaves out a row in a currency with no rate instead of counting it one to one', async () => {
    const transactions = query([{ date: '2026-04-02', currency: 'EUR', categoryId: 'fuel', each: '80', count: '1' }]);
    const exchangeRates = { getRateCurve: vi.fn(async () => []) };

    const figures = await measurePeriods(
      { transactions: transactions as never, exchangeRates: exchangeRates as never },
      'ws-1',
      [{ budget: budget('plain', 'fuel', BudgetRolloverMode.NONE), family: ['fuel'], periods: [april] }],
    );

    expect(exchangeRates.getRateCurve).toHaveBeenCalledTimes(1);
    // A row with no rate makes the period unknown, not zero.
    expect(figures.get('plain')?.[0].spent).toBeNull();
    expect(figures.get('plain')?.[0].percentUsed).toBeNull();
  });
});
