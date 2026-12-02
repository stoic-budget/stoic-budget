import { countedBudgets, isUnder, plannedOverDays } from '@/modules/budgets/left-to-spend.util';

/** The rules the dashboard's tile kept (#658), now on the server. */
describe('countedBudgets', () => {
  const b = (id: string, categoryId: string, goalId: string | null = null, createdAt = '2026-01-01') => ({
    id,
    categoryId,
    goalId,
    createdAt,
  });

  it("counts a goal's budget only where no standalone budget covers its category", () => {
    const groceries = b('g', 'groceries');
    const travel = b('t', 'travel', 'trip');
    expect(countedBudgets([groceries, b('gt', 'groceries', 'trip'), travel])).toEqual([groceries, travel]);
  });

  it("counts the oldest of two goals' budgets on one category, whatever order they load in", () => {
    const older = b('a', 'food', 'a', '2026-01-01');
    const newer = b('b', 'food', 'b', '2026-02-01');
    expect(countedBudgets([newer, older])).toEqual([older]);
    expect(countedBudgets([older, newer])).toEqual([older]);
  });
});

describe('plannedOverDays', () => {
  const november = { from: '2026-11-01', to: '2026-11-30' };
  const whole = (perDay: number) => [{ ...november, perDay }];
  const tree = new Map<string, string | null>([
    ['fruit', 'groceries'],
    ['groceries', 'food'],
    ['food', null],
  ]);

  it('leaves a budget to one on any category above it, on the days that one governs', () => {
    const plans = [
      { categoryId: 'food', spans: whole(20) },
      { categoryId: 'fruit', spans: whole(5) },
    ];
    expect(plannedOverDays(plans, november, tree)).toBeCloseTo(600);
  });

  it("gives a subcategory's budget the days its parent's does not govern", () => {
    const plans = [
      // Food only from the 16th.
      { categoryId: 'food', spans: [{ from: '2026-11-16', to: '2026-11-30', perDay: 20 }] },
      { categoryId: 'groceries', spans: whole(10) },
    ];
    expect(plannedOverDays(plans, november, tree)).toBeCloseTo(15 * 10 + 15 * 20);
  });

  it('counts the stricter of two budgets on one category, once', () => {
    const plans = [
      { categoryId: 'food', spans: whole(20) },
      { categoryId: 'food', spans: whole(10) },
    ];
    expect(plannedOverDays(plans, november, tree)).toBeCloseTo(300);
  });

  it('keeps a budget whose categories loop', () => {
    const loop = new Map<string, string | null>([
      ['x', 'y'],
      ['y', 'x'],
    ]);
    expect(plannedOverDays([{ categoryId: 'x', spans: whole(1) }], november, loop)).toBeCloseTo(30);
  });
});

describe('isUnder', () => {
  it('finds a category under another however deep, and stops at a loop', () => {
    const tree = new Map<string, string | null>([
      ['fruit', 'groceries'],
      ['groceries', 'food'],
      ['x', 'y'],
      ['y', 'x'],
    ]);
    expect(isUnder('fruit', 'food', tree)).toBe(true);
    expect(isUnder('food', 'fruit', tree)).toBe(false);
    expect(isUnder('x', 'food', tree)).toBe(false);
  });
});
