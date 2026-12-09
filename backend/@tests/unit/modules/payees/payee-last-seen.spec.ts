import { PayeesService } from '@/modules/payees/payees.service';

describe('PayeesService list: the day a payee was last seen', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    process.env.TZ = zone;
  });

  const lastSeenOf = async (lastSeen: () => Date | string) => {
    const builder: Record<string, unknown> = {};
    for (const step of [
      'where',
      'andWhere',
      'leftJoin',
      'select',
      'groupBy',
      'orderBy',
      'addOrderBy',
      'offset',
      'limit',
    ]) {
      builder[step] = () => builder;
    }
    builder.clone = () => builder;
    builder.getCount = async () => 1;
    builder.getRawMany = async () => [
      { id: 'p-1', name: 'ACME Store', transactionCount: 1, lastSeen: lastSeen() },
    ];
    const service = new PayeesService(
      { createQueryBuilder: () => builder } as never,
      { find: async () => [] } as never,
      {} as never,
      {} as never,
      { categoriesForPayees: async () => new Map() } as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const { data } = await service.list('ws-1', {}, null);
    return data[0].lastSeen;
  };

  it("is the column's day on a server east of UTC", async () => {
    process.env.TZ = 'Europe/Berlin';
    // node-pg reads a `date` column as local midnight.
    expect(await lastSeenOf(() => new Date(2026, 2, 27))).toBe('2026-03-27');
  });

  it('keeps a day that arrives as text', async () => {
    process.env.TZ = 'America/New_York';
    expect(await lastSeenOf(() => '2026-03-27')).toBe('2026-03-27');
  });
});
