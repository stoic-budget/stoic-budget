import { SubscriptionFrequency } from '@/entities/subscription.entity';
import { SubscriptionsService } from '@/modules/subscriptions/subscriptions.service';

const stored = () => ({ id: 'sub-1', vendorName: 'ACME Cloud', amount: 10, currency: 'USD' });

const serviceWith = (workspaceCurrency: string | null = null) =>
  Object.assign(Object.create(SubscriptionsService.prototype), {
    findOne: async () => stored(),
    assertCategoryInWorkspace: async () => undefined,
    assertBudgetInWorkspace: async () => undefined,
    subscriptionRepository: { create: (row: object) => row, save: async (row: object) => row },
    audit: async () => undefined,
    exchangeRatesService: { workspaceCurrency: async () => workspaceCurrency },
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

  it('is the workspace currency on create when none is given, not the installation default', async () => {
    const before = process.env.DEFAULT_CURRENCY;
    process.env.DEFAULT_CURRENCY = 'JPY';
    try {
      const saved = await serviceWith('KZT').create('ws-1', 'user-1', {
        vendorName: 'ACME Cloud',
        amount: 10,
        frequency: SubscriptionFrequency.MONTHLY,
      } as never);

      expect(saved).toMatchObject({ currency: 'KZT' });
    } finally {
      if (before === undefined) delete process.env.DEFAULT_CURRENCY;
      else process.env.DEFAULT_CURRENCY = before;
    }
  });

  it('keeps a code that is not a currency as it is, never swapped for the workspace currency', async () => {
    const saved = await serviceWith('KZT').create('ws-1', 'user-1', {
      vendorName: 'ACME Cloud',
      amount: 10,
      currency: 'usdt',
      frequency: SubscriptionFrequency.MONTHLY,
    } as never);

    expect(saved).toMatchObject({ currency: 'USDT' });
  });

  it('fails the create when the workspace currency cannot be read, instead of storing a guess', async () => {
    const service = Object.assign(serviceWith(), {
      exchangeRatesService: {
        workspaceCurrency: async (_id: string, strict?: boolean) => {
          if (strict) throw new Error('database unavailable');
          return null;
        },
      },
    });

    await expect(
      service.create('ws-1', 'user-1', {
        vendorName: 'ACME Cloud',
        amount: 10,
        frequency: SubscriptionFrequency.MONTHLY,
      } as never),
    ).rejects.toThrow('database unavailable');
  });
});
