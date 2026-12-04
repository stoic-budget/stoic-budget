import { PayablesService } from '@/modules/payables/payables.service';

/** The list of one bill in `currency` with `unbooked` money not in an account yet. */
const listed = async (currency: string, unbooked: number) => {
  const bill = { id: 'payable-1', currency };
  const service = Object.assign(Object.create(PayablesService.prototype), {
    buildFilteredQuery: () => ({}),
    applySorting: () => ({
      skip: () => ({ take: () => ({ getManyAndCount: async () => [[bill], 1] }) }),
    }),
    unbookedPayments: { unbookedByPayable: async () => new Map([[bill.id, unbooked]]) },
    tagsOf: async () => new Map(),
  }) as PayablesService;
  const { data } = await service.findAll('ws-1', {});
  return data[0];
};

describe('the unbooked part of a bill', () => {
  it.each([
    ['KWD', 10.125, '10.125'],
    ['EUR', 10.5, '10.50'],
    ['EUR', 0, '0.00'],
  ])('in %s prints %s as %s', async (currency, unbooked, printed) => {
    await expect(listed(currency, unbooked)).resolves.toMatchObject({
      unbookedAmount: printed,
      tags: [],
    });
  });
});
