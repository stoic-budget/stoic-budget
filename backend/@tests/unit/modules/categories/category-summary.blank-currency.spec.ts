import { CategorySummaryService } from '@/modules/categories/category-summary.service';

const queryOver = (rows: unknown[]) => {
  const builder: unknown = new Proxy(
    {},
    {
      get: (_target, key) => (key === 'getRawMany' ? async () => rows : () => builder),
    },
  );
  return { createQueryBuilder: () => builder };
};

describe('category summary', () => {
  it('counts a row with no currency code in the workspace currency, with no rate named', async () => {
    const raw = [
      {
        day: '2026-12-03',
        type: 'expense',
        currency: '',
        categoryId: 'cat-1',
        payeeId: null,
        count: '1',
        purchases: '1',
        amount: '40',
      },
    ];
    const categories = {
      find: async () => [{ id: 'cat-1', name: 'Groceries', parentId: null, type: 'expense' }],
    };
    const service = new CategorySummaryService(
      categories as never,
      queryOver(raw) as never,
      { getRateOrNull: async () => null } as never,
      { resolve: async () => 'EUR' } as never,
    );

    const summary = await service.summary('ws-1', 'cat-1', null, '2026-12-10');

    expect(summary.missingRates).toEqual([]);
    expect(summary.thisMonth).toBe(40);
  });
});
