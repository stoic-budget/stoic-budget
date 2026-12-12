import { PayeePeersService } from '../../../../src/modules/payees/payee-peers.service';

/** A query builder that takes any chain and answers `rows`. */
function query(rows: unknown[]) {
  const builder: unknown = new Proxy(
    {},
    {
      get: (_target, name) => {
        if (name === 'then') return undefined;
        if (name === 'getRawMany') return async () => rows;
        return () => builder;
      },
    },
  );
  return builder;
}

describe('PayeePeersService without a rate', () => {
  it('draws no lines: the rows that convert are not what the payee took', async () => {
    const month = new Date().toISOString().slice(0, 7);
    const paid = (currency: string) => ({
      payeeId: 'p-1',
      month,
      currency,
      day: `${month}-01`,
      amount: '40',
      count: '1',
      type: 'expense',
      categoryId: null,
    });
    const service = new PayeePeersService(
      {
        findOne: async () => ({ id: 'p-1', name: 'ACME Store' }),
        find: async () => [],
      } as never,
      { find: async () => [] } as never,
      { createQueryBuilder: () => query([paid('EUR'), paid('XTS')]) } as never,
      { categoriesForPayees: async () => new Map() } as never,
      { getRateOrNull: async () => null } as never,
      { resolve: async () => 'EUR' } as never,
    );

    const result = await service.peers('ws-1', 'p-1', null);

    expect(result.missingRates).toEqual(['XTS']);
    expect(result.series).toEqual([]);
  });
});
