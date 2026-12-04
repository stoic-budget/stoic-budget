import { SubscriptionsController } from '@/modules/subscriptions/subscriptions.controller';
import { SubscriptionsService } from '@/modules/subscriptions/subscriptions.service';

const charge = (currency: string, amount: string) => ({
  id: 'charge-1',
  amount,
  expectedAmount: amount,
  currency,
  chargeDate: '2026-11-01',
  createdAt: new Date('2026-11-01T10:00:00Z'),
});

describe('a subscription figure in its own currency', () => {
  it.each([
    ['KWD', '3.1250', '3.125'],
    ['EUR', '3.1000', '3.10'],
  ])('lists a %s charge of %s as %s', async (currency, stored, printed) => {
    const service = Object.assign(Object.create(SubscriptionsService.prototype), {
      findOne: async () => ({ id: 'sub-1' }),
      chargeRepository: { find: async () => [charge(currency, stored)] },
      decisionRepository: { find: async () => [] },
      autoLinkPayees: async () => [],
    }) as SubscriptionsService;

    const { charges } = await service.getDetails('sub-1', 'ws-1');

    expect(charges[0]).toMatchObject({ amount: printed, expectedAmount: printed });
  });

  it('exports the price of a KWD subscription in fils', async () => {
    const report = {
      currency: 'EUR',
      missingRates: [],
      rows: [{ vendorName: 'ACME Cloud', monthlyCost: 9, amount: 3.125, subscriptionCurrency: 'KWD' }],
    };
    const controller = Object.assign(Object.create(SubscriptionsController.prototype), {
      subscriptionsService: { getBusinessReport: async () => report },
    }) as SubscriptionsController;

    const csv = await controller.businessReport('ws-1', { format: 'csv' } as never, {
      setHeader: vi.fn(),
    } as never);

    expect(String(csv).split('\n')[1]).toContain(',9.00,3.125,"KWD",');
  });
});
