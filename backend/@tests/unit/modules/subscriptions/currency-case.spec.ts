import { SubscriptionFrequency } from '@/entities/subscription.entity';
import { SubscriptionsService } from '@/modules/subscriptions/subscriptions.service';

const stored = () => ({ id: 'sub-1', vendorName: 'ACME Cloud', amount: 10, currency: 'USD' });

const serviceWith = () =>
  Object.assign(Object.create(SubscriptionsService.prototype), {
    findOne: async () => stored(),
    assertCategoryInWorkspace: async () => undefined,
    assertBudgetInWorkspace: async () => undefined,
    subscriptionRepository: { create: (row: object) => row, save: async (row: object) => row },
    audit: async () => undefined,
  }) as SubscriptionsService;

describe('a subscription currency typed in lower case', () => {
  it('is stored as a code on update', async () => {
    await expect(
      serviceWith().update('sub-1', 'ws-1', 'user-1', { currency: 'eur' }),
    ).resolves.toMatchObject({ currency: 'EUR' });
  });

  it('is stored as a code on create', async () => {
    const saved = await serviceWith().create('ws-1', 'user-1', {
      vendorName: 'ACME Cloud',
      amount: 10,
      frequency: SubscriptionFrequency.MONTHLY,
      currency: 'eur',
    } as never);

    expect(saved).toMatchObject({ currency: 'EUR' });
  });
});
