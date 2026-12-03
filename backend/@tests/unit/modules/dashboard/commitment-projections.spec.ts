import type { LoanTerms } from '@/entities/loan-terms.entity';
import type { Payable } from '@/entities/payable.entity';
import { SubscriptionFrequency } from '@/entities/subscription.entity';
import {
  projectedOccurrences,
  projectSubscriptionCharges,
  seriesToProject,
} from '@/modules/dashboard/commitment-projections';
import { buildSchedule } from '@/modules/loans/engine/loan-plan';
import { planInputOf } from '@/modules/loans/loan-plan-input';
import { reminderRule } from '@/modules/loans/loan-reminder-series';

const day = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()];

describe('projectSubscriptionCharges', () => {
  it('charges on the 31st again after a short month', () => {
    const charges = projectSubscriptionCharges(
      new Date(2026, 0, 31),
      SubscriptionFrequency.MONTHLY,
      new Date(2026, 0, 1),
      new Date(2026, 4, 31),
      400,
    );

    expect(charges.map(day)).toEqual([
      [2026, 1, 31],
      [2026, 2, 28],
      [2026, 3, 31],
      [2026, 4, 30],
      [2026, 5, 31],
    ]);
  });

  it('rolls a next charge left in the past forward to the next real one', () => {
    const charges = projectSubscriptionCharges(
      new Date(2025, 11, 31),
      SubscriptionFrequency.MONTHLY,
      new Date(2026, 2, 15),
      new Date(2026, 4, 1),
      400,
    );

    expect(charges.map(day)).toEqual([
      [2026, 3, 31],
      [2026, 4, 30],
    ]);
  });

  it('counts a charge due today', () => {
    const charges = projectSubscriptionCharges(
      new Date(2026, 2, 15),
      SubscriptionFrequency.MONTHLY,
      new Date(2026, 2, 15),
      new Date(2026, 2, 31),
      400,
    );

    expect(charges.map(day)).toEqual([[2026, 3, 15]]);
  });

  it('catches up however long the next charge was left behind', () => {
    const charges = projectSubscriptionCharges(
      new Date(2000, 0, 3),
      SubscriptionFrequency.WEEKLY,
      new Date(2026, 10, 23),
      new Date(2026, 11, 7),
      60,
    );

    // Mondays: 23 and 30 November, 7 December.
    expect(charges.length).toBe(3);
    expect(charges.every(charge => charge.getDay() === 1)).toBe(true);
  });
});

/**
 * A loan's bills follow the loan's schedule, not the newest bill's amount: an
 * interest-only loan of 100,000 at 6% over 8 months asks 500 a month and the
 * whole balance with the last one (#1123).
 */
describe('projecting a loan series', () => {
  const terms = {
    workspaceId: 'ws-1',
    walletId: 'wallet-loan',
    principal: '100000.00',
    startDate: '2026-12-01',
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
  const first = rows[0];
  const newest = {
    id: 'p-loan-1',
    workspaceId: 'ws-1',
    vendor: 'ACME Bank Loan',
    amount: String(first.payment),
    baseAmount: null,
    currency: 'EUR',
    occurrenceDate: first.date,
    catchUpOnce: false,
    loanWalletId: terms.walletId,
    recurrence: reminderRule(rows, terms.paymentDay),
  } as unknown as Payable;

  const repoWith = (loans: LoanTerms[]) => {
    const find = vi.fn(async () => loans);
    const builder = {
      withDeleted: () => builder,
      where: () => builder,
      andWhere: () => builder,
      getMany: async () => [newest],
    };
    return {
      find,
      repo: {
        query: vi.fn(async () => [{ id: newest.id }]),
        createQueryBuilder: () => builder,
        manager: { getRepository: () => ({ find }) },
      } as never,
    };
  };

  const [year, month, dayOfMonth] = first.date.split('-').map(Number);
  const today = new Date(year, month - 1, dayOfMonth);
  const horizon = new Date(year + 1, month - 1, dayOfMonth);

  it('takes each amount from the schedule, the last one with the whole balance', async () => {
    const { repo, find } = repoWith([terms]);
    const [series] = await seriesToProject(repo, 'ws-1');

    const amounts = projectedOccurrences(series.newest, today, horizon, series.schedule).map(
      next => next.amount,
    );

    expect(amounts).toEqual([500, 500, 500, 500, 500, 500, 100_500]);
    expect(find).toHaveBeenCalledWith({
      where: expect.objectContaining({ workspaceId: 'ws-1' }),
      // The account's currency sets the minor unit of the schedule (#1216).
      relations: { wallet: true },
    });
  });

  it('keeps the newest amount when the loan has no terms left', async () => {
    const { repo } = repoWith([]);
    const [series] = await seriesToProject(repo, 'ws-1');

    const amounts = projectedOccurrences(series.newest, today, horizon, series.schedule).map(
      next => next.amount,
    );

    expect(amounts).toEqual(Array(7).fill(500));
  });
});
