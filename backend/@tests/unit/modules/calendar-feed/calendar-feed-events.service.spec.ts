import { SubscriptionFrequency, SubscriptionStatus } from '@/entities/subscription.entity';
import { CalendarFeedEventsService } from '@/modules/calendar-feed/calendar-feed-events.service';
import type { FeedContext } from '@/modules/calendar-feed/calendar-feed-format';

/**
 * The feed puts each charge of a subscription on its billing day: a plan billed
 * on the 31st whose next charge was clamped to 28 February is charged again on
 * 31 March and 30 April, not on the 28th (#1835).
 */
describe('CalendarFeedEventsService subscription charges', () => {
  const context: FeedContext = {
    workspaceId: 'ws-1',
    memberId: 'member-1',
    locale: 'en',
    labels: { subscriptionCharge: '{{name}}: {{amount}}' } as FeedContext['labels'],
    today: '2027-02-20',
  };
  const subscription = {
    id: 'sub-stream',
    workspaceId: 'ws-1',
    vendorName: 'Stream Co',
    amount: '9.99',
    currency: 'EUR',
    status: SubscriptionStatus.ACTIVE,
    frequency: SubscriptionFrequency.MONTHLY,
    billingDay: 31,
    nextChargeDate: '2027-02-28',
    updatedAt: new Date(2027, 0, 31),
  };

  it('puts the charges after a clamped 28 February back on the 31st or the month end (#1835)', async () => {
    const find = vi.fn(async () => [subscription]);
    const service = new CalendarFeedEventsService(
      {} as never,
      {} as never,
      { find } as never,
      {} as never,
    );

    const events = await service.events(context, {
      payables: false,
      subscriptions: true,
      taxDeadlines: false,
      invoices: false,
    });

    expect(events.map(event => event.date)).toEqual([
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
      '2027-06-30',
      '2027-07-31',
    ]);
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ workspaceId: 'ws-1' }) }),
    );
  });
});
