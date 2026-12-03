import type { LoanTerms } from '@/entities/loan-terms.entity';
import type { Payable } from '@/entities/payable.entity';
import type { FeedContext } from '@/modules/calendar-feed/calendar-feed-format';
import { CalendarFeedPayablesService } from '@/modules/calendar-feed/calendar-feed-payables.service';
import { buildSchedule } from '@/modules/loans/engine/loan-plan';
import { planInputOf } from '@/modules/loans/loan-plan-input';
import { reminderRule } from '@/modules/loans/loan-reminder-series';

/** A query builder whose every step chains, ending in `result`. */
const builderOf = (result: unknown) => {
  const builder: Record<string, unknown> = {};
  for (const step of ['where', 'andWhere', 'orderBy', 'take', 'withDeleted', 'select']) {
    builder[step] = () => builder;
  }
  builder.getMany = async () => result;
  builder.getRawMany = async () => result;
  return builder;
};

/**
 * The feed's projected loan bills follow the loan's schedule: an interest-only
 * loan of 100,000 at 6% over 8 months asks 500 a month and the whole balance
 * with the last one (#1123).
 */
describe('CalendarFeedPayablesService projected loan bills', () => {
  const terms = {
    workspaceId: 'ws-1',
    walletId: 'wallet-loan',
    principal: '100000.00',
    startDate: '2026-11-01',
    termMonths: 8,
    paymentDay: 1,
    method: 'interest_only',
    dayCount: '30/360',
    annualRate: '6.0000',
    rateChanges: [],
    extraPayments: [],
    recurringExtra: null,
    extraMode: 'reduce_term',
  } as unknown as LoanTerms;
  const rows = buildSchedule(planInputOf(terms)).rows;
  const newest = {
    id: 'p-loan-1',
    workspaceId: 'ws-1',
    seriesId: 'series-loan',
    vendor: 'ACME Bank Loan',
    amount: '500.00',
    baseAmount: null,
    currency: 'EUR',
    // The fourth bill is made; the feed looks 180 days on from it, past the last payment.
    occurrenceDate: rows[3].date,
    catchUpOnce: false,
    loanWalletId: terms.walletId,
    remindDaysBefore: 3,
    recurrence: reminderRule(rows, terms.paymentDay),
  } as unknown as Payable;
  const context: FeedContext = {
    workspaceId: 'ws-1',
    memberId: 'member-1',
    locale: 'en',
    labels: { payableDue: '{{name}}: {{amount}}' } as FeedContext['labels'],
    today: rows[3].date,
  };

  it('puts the whole balance on the last bill', async () => {
    const find = vi.fn(async () => [terms]);
    const createQueryBuilder = vi
      .fn()
      .mockReturnValueOnce(builderOf([])) // bills already made in the window
      .mockReturnValueOnce(builderOf([newest])) // the newest bill of each series
      .mockReturnValueOnce(builderOf([])); // none tied to another member's private row
    const repo = {
      createQueryBuilder,
      query: vi.fn(async () => [{ id: newest.id }]),
      manager: { getRepository: () => ({ find }) },
    };
    const service = new CalendarFeedPayablesService(repo as never);

    const events = await service.events(context, false);

    const amounts = events.map(event => Number(event.summary.replace(/[^\d.]/g, '')));
    expect(amounts).toEqual([500, 500, 500, 100_500]);
    expect(find).toHaveBeenCalledWith({
      where: expect.objectContaining({ workspaceId: 'ws-1' }),
      relations: { wallet: true },
    });
  });
});
