import { DashboardService } from '../../../../src/modules/dashboard/dashboard.service';

/** A mock whose every unnamed member is a call that answers the mock again. */
const anything = (members: Record<string, unknown> = {}): never => {
  const proxy: object = new Proxy(members, {
    get: (target, name: string) =>
      name in target ? target[name] : name === 'then' ? undefined : () => proxy,
  });
  return proxy as never;
};

/** One day's rows: `getSnapshot` reads them as flows, `getUnconfirmedCash` as sums. */
const serviceWith = (rows: unknown[]) =>
  Object.assign(Object.create(DashboardService.prototype), {
    transactionRepo: anything({
      createQueryBuilder: () => anything({ getRawMany: async () => rows }),
      query: async () => [],
    }),
    payableRepo: anything({
      createQueryBuilder: () => anything({ getRawMany: async () => [] }),
      query: async () => [],
    }),
    workspaceRepo: anything({ findOne: async () => ({ currency: 'EUR' }) }),
    exchangeRatesService: anything({
      getRateOrNull: async () => null,
      coverageForWorkspace: async () => [],
      workspaceCurrency: async () => 'EUR',
      workspaceTimeZone: async () => 'UTC',
    }),
  });

const waiting = (currency: string, amount: string) => ({
  currency,
  day: '2026-09-03',
  income: '0',
  expense: '0',
  unapprovedCash: amount,
  amount,
  count: '1',
});

describe('money waiting for review without a rate', () => {
  const rows = [waiting('EUR', '-40'), waiting('ZZM', '-9000')];

  it('is unknown on the snapshot, not the rated rows alone', async () => {
    const snapshot = await serviceWith(rows).getSnapshot('ws-1', new Date(), new Date());

    expect(snapshot.unapprovedCash).toBeNull();
  });

  it('is unknown in data health too', async () => {
    await expect(serviceWith(rows).getUnconfirmedCash('ws-1', null)).resolves.toBeNull();
  });

  it('is the sum while every row has a rate', async () => {
    const rated = [waiting('EUR', '-40'), waiting('EUR', '10')];

    await expect(serviceWith(rated).getUnconfirmedCash('ws-1', null)).resolves.toBe(-30);
  });
});
