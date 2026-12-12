import { TagSummaryService } from '../../../../src/modules/tags/tag-summary.service';

/** A query builder that answers `rows`, whatever was asked of it. */
const queryOf = (rows: unknown[]) => {
  const query: object = new Proxy(
    {},
    {
      get: (_, name) =>
        name === 'getRawMany' ? async () => rows : name === 'then' ? undefined : () => query,
    },
  );
  return query;
};

const row = (type: string, currency: string, amount: string) => ({
  day: '2026-03-02',
  type,
  currency,
  categoryId: null,
  payeeId: null,
  count: '1',
  purchases: '1',
  amount,
});

const summaryOf = (rows: unknown[]) => {
  const manager = { find: async () => [], findOne: async () => null };
  const service = new TagSummaryService(
    {
      findOne: async () => ({ id: 'tag-1', workspaceId: 'ws-1', name: 'Trip', color: '#000' }),
      manager,
    } as never,
    { createQueryBuilder: () => queryOf(rows) } as never,
    { getRateOrNull: async () => null } as never,
    { resolve: async () => 'EUR' } as never,
  );
  return service.summary('ws-1', 'tag-1', null);
};

describe('tag summary with a row without a rate', () => {
  it('shows the months and breakdowns, null only where an unrated row counts', async () => {
    const summary = await summaryOf([
      row('income', 'EUR', '50'),
      row('expense', 'EUR', '10'),
      row('expense', 'ZZM', '9000'),
    ]);

    expect(summary).toMatchObject({
      spent: null,
      received: 50,
      net: null,
      direction: 'income',
      months: [{ month: '2026-03', amount: 50 }],
      categories: [{ id: null, amount: 50 }],
      years: [{ year: 2026, amount: 50 }],
      missingRates: ['ZZM'],
    });
  });

  it('keeps the side of a tag that has only one', async () => {
    const summary = await summaryOf([row('expense', 'EUR', '10'), row('expense', 'ZZM', '9000')]);

    expect(summary).toMatchObject({
      direction: 'expense',
      months: [{ month: '2026-03', amount: null }],
    });
  });
});
