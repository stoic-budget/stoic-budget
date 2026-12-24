import { topCategories, topMerchants } from '../../../../src/modules/dashboard/top-lists';

/** A query builder that answers `rows`, whatever was asked of it. */
const queryOf = (rows: unknown[]) => {
  const query: Record<string, unknown> = { getRawMany: async () => rows };
  for (const method of ['leftJoin', 'leftJoinAndSelect', 'select', 'addSelect', 'andWhere', 'groupBy', 'addGroupBy', 'setParameter']) {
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

/** A rate for the workspace's own currency only; like the real one, `missing` fills as it converts. */
const converter = async () => {
  const missing: string[] = [];
  const convert = (amount: string | number, currency: string) => {
    if (currency === 'EUR') return Number(amount);
    if (!missing.includes(currency)) missing.push(currency);
    return 0;
  };
  return Object.assign(convert, { missing, missingFrom: [] }) as never;
};

describe('dashboard top lists without a rate', () => {
  it('ranks nothing rather than the rows that have one', async () => {
    const rows = [row('EUR'), row('ZZM')];
    await expect(topMerchants(queryOf(rows), null, 'EUR', converter)).resolves.toEqual([]);
    await expect(topCategories(queryOf(rows), 'EUR', converter)).resolves.toEqual([]);
  });

  it('ranks the rows when each has a rate', async () => {
    const rows = [row('EUR')];
    await expect(topMerchants(queryOf(rows), null, 'EUR', converter)).resolves.toEqual([
      { name: 'ACME Store', amount: 10, count: 1 },
    ]);
    await expect(topCategories(queryOf(rows), 'EUR', converter)).resolves.toHaveLength(1);
  });
});
