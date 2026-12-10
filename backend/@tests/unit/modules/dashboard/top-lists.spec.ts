import { topCategories, topMerchants } from '../../../../src/modules/dashboard/top-lists';

/** A query builder that answers `rows`, whatever was asked of it. */
const queryOf = (rows: unknown[]) => {
  const query: Record<string, unknown> = { getRawMany: async () => rows };
  for (const method of ['select', 'addSelect', 'andWhere', 'groupBy', 'addGroupBy', 'setParameter']) {
    query[method] = () => query;
  }
  return query as never;
};

const row = (currency: string) => ({
  id: 'cat-1',
  name: 'ACME Store',
  color: null,
  icon: null,
  currency,
  day: '2026-09-03',
  amount: '10',
  count: '1',
  purchases: '1',
});

/** A rate for the workspace's own currency only. */
const converter = async () =>
  Object.assign((amount: number) => amount, {
    missing: [{ currency: 'ZZM', firstDay: '2026-09-03' }],
    missingFrom: new Map(),
  }) as never;

describe('dashboard top lists without a rate', () => {
  it('ranks nothing rather than the rows that have one', async () => {
    const rows = [row('EUR'), row('ZZM')];
    await expect(topMerchants(queryOf(rows), null, 'EUR', converter)).resolves.toEqual([]);
    await expect(topCategories(queryOf(rows), 'EUR', converter)).resolves.toEqual([]);
  });
});
