import { PayeesOverviewService } from '../../../src/modules/payees/payees-overview.service';
import { SubscriptionsService } from '../../../src/modules/subscriptions/subscriptions.service';

/** A mock whose every unnamed member is a call that answers the mock again. */
const anything = (members: Record<string, unknown> = {}): never => {
  const proxy: object = new Proxy(members, {
    get: (target, name: string) =>
      name in target ? target[name] : name === 'then' ? undefined : () => proxy,
  });
  return proxy as never;
};

const noRates = anything({ getRateOrNull: async () => null });

describe('rankings with a figure nobody can convert', () => {
  it('orders payees by how often they were paid, not by the amounts that converted', async () => {
    const paid = (payeeId: string, currency: string, amount: string, count: string) => ({
      payeeId,
      currency,
      amount,
      count,
      purchases: count,
      day: '2026-03-02',
      lastSeen: '2026-03-02',
    });
    const rows = [paid('dear', 'EUR', '900', '1'), paid('often', 'ZZM', '5000', '3')];
    const payees = anything({
      find: async () => [
        { id: 'dear', name: 'ACME Store' },
        { id: 'often', name: 'Beta Shop' },
      ],
      manager: anything({
        find: async () => [],
        query: async () => [],
        createQueryBuilder: () => anything({ getRawMany: async () => [] }),
      }),
    });
    const service = new PayeesOverviewService(
      payees,
      anything({ find: async () => [] }),
      anything({ createQueryBuilder: () => anything({ getRawMany: async () => rows }) }),
      anything({ categoriesForPayees: async () => new Map() }),
      noRates,
      anything({ resolve: async () => 'EUR' }),
    );

    const result = await service.overview('ws-1', { month: '2026-03' }, null);

    expect(result.rows.map(row => [row.id, row.amount])).toEqual([
      ['often', null],
      ['dear', 900],
    ]);
  });

  const subscription = (vendorName: string, currency: string, owner: string) => ({
    id: vendorName,
    vendorName,
    currency,
    amount: '10',
    frequency: 'monthly',
    nextChargeDate: new Date(Date.now() + 86_400_000),
    ownerId: owner,
    owner: { name: owner },
  });

  const subscriptions = () =>
    Object.assign(Object.create(SubscriptionsService.prototype), {
      subscriptionRepository: {
        find: async () => [
          subscription('ACME Cloud', 'ZZM', 'Member One'),
          subscription('Beta Mail', 'EUR', 'Member Two'),
        ],
      },
      workspaceRepository: anything({ findOne: async () => ({ id: 'ws-1', currency: 'EUR' }) }),
      payableRepository: { find: async () => [] },
      invoiceRepository: { find: async () => [] },
      exchangeRatesService: noRates,
    }) as SubscriptionsService;

  it('does not put the charge calendar row without a price below the priced ones', async () => {
    const calendar = await subscriptions().getChargeCalendar('ws-1', 2);

    expect(calendar.rows.map(row => row.vendorName)).toEqual(['ACME Cloud', 'Beta Mail']);
  });

  it('does not put the owner without a monthly cost below the others', async () => {
    const report = await subscriptions().getBusinessReport('ws-1');

    expect(report.byOwner.map(owner => [owner.owner, owner.monthlyCost])).toEqual([
      ['Member One', null],
      ['Member Two', 10],
    ]);
  });
});
