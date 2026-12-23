import type { FeedContext } from '@/modules/calendar-feed/calendar-feed-format';
import { CalendarFeedEventsService } from '@/modules/calendar-feed/calendar-feed-events.service';
import { calendarFeedLabels } from '@/modules/calendar-feed/calendar-feed-translations';
import type { TaxDeadline } from '@/modules/tax-reminders/tax-deadline-source';
import type { TaxDeadlinesService } from '@/modules/tax-reminders/tax-deadlines.service';

const context: FeedContext = {
  workspaceId: 'ws-1',
  memberId: 'member-1',
  locale: 'en',
  labels: calendarFeedLabels('en'),
  today: '2027-04-01',
};

const deadline = (overrides: Partial<TaxDeadline>): TaxDeadline => ({
  kind: 'vat_return',
  periodStart: '2027-01-01',
  periodEnd: '2027-03-31',
  dueDate: '2027-04-10',
  daysLeft: 9,
  done: false,
  filedElsewhere: false,
  returnName: 'Example VAT return',
  basis: 'statute',
  checkedAt: '2026-12-01',
  ...overrides,
});

const feedOf = (deadlines: TaxDeadline[]) => {
  const getUpcoming = vi.fn(async () => deadlines);
  const service = new CalendarFeedEventsService(
    {} as never,
    { getUpcoming } as unknown as TaxDeadlinesService,
    {} as never,
    {} as never,
  );
  const events = service.events(context, {
    payables: false,
    subscriptions: false,
    taxDeadlines: true,
    invoices: false,
  });
  return { events, getUpcoming };
};

/**
 * The feed lists whatever deadlines a deadline source gives. The open-source
 * build has none, so this is the only place the mapping is exercised there.
 */
describe('CalendarFeedEventsService tax deadlines', () => {
  it('turns each deadline into an event on its due day, filed ones marked filed', async () => {
    const { events, getUpcoming } = feedOf([
      deadline({ dueDate: '2027-04-10' }),
      deadline({
        kind: 'income_tax',
        periodStart: '2026-01-01',
        periodEnd: '2026-12-31',
        dueDate: '2027-03-31',
        done: true,
        returnName: 'Example income tax return',
      }),
    ]);

    expect(await events).toEqual([
      {
        uid: expect.stringMatching(/^tax-income_tax-2026-12-31\.ws-1@/),
        date: '2027-03-31',
        summary: 'Filed: Example income tax return',
      },
      {
        uid: expect.stringMatching(/^tax-vat_return-2027-03-31\.ws-1@/),
        date: '2027-04-10',
        summary: 'Due: Example VAT return',
      },
    ]);
    expect(getUpcoming).toHaveBeenCalledWith('ws-1', '2027-04-01');
  });

  it('adds nothing when no deadline source lists any', async () => {
    expect(await feedOf([]).events).toEqual([]);
  });
});
