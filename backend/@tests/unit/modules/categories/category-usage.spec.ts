import { mergeCategoryUsage } from '@/modules/categories/category-usage';

describe('mergeCategoryUsage', () => {
  it('counts a manual entry once: "N uses" is the transactions, not plus their statements (#1726)', () => {
    // Nine rows filed under the category, four of them manual entries with a statement each.
    const usage = mergeCategoryUsage(
      [{ categoryId: 'groceries', count: '9', lastUsedAt: '2026-11-30' }],
      [{ categoryId: 'groceries', count: '4' }],
    );
    expect(usage.groceries).toEqual({
      transactions: 9,
      statements: 4,
      total: 9,
      lastUsedAt: '2026-11-30',
    });
  });

  it('keeps a category filed only on statements, with no uses', () => {
    const usage = mergeCategoryUsage([], [{ categoryId: 'rent', count: 2 }]);
    expect(usage.rent).toEqual({ transactions: 0, statements: 2, total: 0, lastUsedAt: null });
  });
});
