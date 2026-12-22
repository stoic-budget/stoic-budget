import { countedBudgets, intersect, isUnder, plannedOverDays } from '@/modules/budgets/left-to-spend.util';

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

  it("keeps a goal's budget that governs days no standalone budget on its category does", () => {
    const days = (from: string, to: string) => ({ days: { from, to } });
    const own = { ...b('own', 'food'), ...days('2026-11-01', '2026-11-15') };
    const week = { ...b('week', 'food'), ...days('2026-11-16', '2026-11-20') };
    const hidden = { ...b('hidden', 'food', 'a', '2026-01-01'), ...days('2026-11-03', '2026-11-18') };
    const after = { ...b('after', 'food', 'b', '2026-02-01'), ...days('2026-11-10', '2026-11-30') };
    // The older goal's days all have a standalone budget; the newer one's do not.
    expect(countedBudgets([own, week, hidden, after])).toEqual([own, week, after]);
  });

  it("keeps a newer goal's budget on the days an older one on its category does not govern", () => {
    const days = (from: string, to: string) => ({ days: { from, to } });
    const first = { ...b('first', 'food', 'a', '2026-01-01'), ...days('2026-11-01', '2026-11-15') };
    const next = { ...b('next', 'food', 'b', '2026-02-01'), ...days('2026-11-16', '2026-11-30') };
    const inside = { ...b('inside', 'food', 'c', '2026-03-01'), ...days('2026-11-05', '2026-11-20') };
    // The third one's days all have an older goal's budget.
    expect(countedBudgets([inside, next, first])).toEqual([first, next]);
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

  it('walks the days of December 9999 and stops at its last', () => {
    const december = { from: '9999-12-01', to: '9999-12-31' };
    expect(plannedOverDays([{ categoryId: 'food', spans: [{ ...december, perDay: 1 }] }], december, tree)).toBe(31);
  });

  it('keeps a budget whose categories loop', () => {
    const loop = new Map<string, string | null>([
      ['x', 'y'],
      ['y', 'x'],
    ]);
    expect(plannedOverDays([{ categoryId: 'x', spans: whole(1) }], november, loop)).toBeCloseTo(30);
  });
});

describe('intersect', () => {
  it('compares days as dates, so a week running into year 10000 ends at 9999-12-31', () => {
    expect(intersect({ from: '9999-12-27', to: '10000-01-02' }, { from: '9999-12-01', to: '9999-12-31' })).toEqual({
      from: '9999-12-27',
      to: '9999-12-31',
    });
    expect(intersect({ from: '10000-01-03', to: '10000-01-09' }, { from: '2026-01-01', to: '9999-12-31' })).toBeNull();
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
