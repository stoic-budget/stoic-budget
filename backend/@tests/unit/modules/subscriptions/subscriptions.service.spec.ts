import { resetWorkspaceZoneCache } from '@/common/utils/workspace-time-zone.util';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { AuditAction, EntityType } from '@/entities/audit-event.entity';
import { Budget } from '@/entities/budget.entity';
import {
  Subscription,
  SubscriptionFrequency,
  SubscriptionStatus,
} from '@/entities/subscription.entity';
import { SubscriptionCharge } from '@/entities/subscription-charge.entity';
import { Transaction, TransactionCategorySource } from '@/entities/transaction.entity';
import { SubscriptionsService } from '@/modules/subscriptions/subscriptions.service';

const createRepoMock = () => ({
  create: vi.fn(),
  save: vi.fn(),
  find: vi.fn(),
  findOne: vi.fn(),
  count: vi.fn(),
  remove: vi.fn(),
});

/** A payment row as `recordedPayments` selects it: the charge, its subscription, and its bank row's figures. */
const paymentRow = (over: Record<string, unknown> = {}) => ({
  id: 'charge-1',
  subscriptionId: 'sub-1',
  expectedDate: null,
  frequency: SubscriptionFrequency.MONTHLY,
  vendorName: 'ACME Radio',
  vendorDomain: null,
  price: '20',
  priceCurrency: 'USD',
  amount: '20',
  currency: 'USD',
  day: '2026-01-01',
  ...over,
});

describe('SubscriptionsService', () => {
  const subscriptionRepository = createRepoMock();
  const notificationsService = {
    createForWorkspaceMembers: vi.fn(),
  };
  const workspaceMemberRepository = {
    findOne: vi.fn(),
  };
  const decisionRepository = {
    create: vi.fn(),
    save: vi.fn(),
  };
  const transactionRepository = {
    find: vi.fn(),
    findOne: vi.fn(),
    createQueryBuilder: vi.fn(),
    // Rows refused as a subscription's payment: none unless a test says so.
    manager: { query: vi.fn(async () => []) },
  };
  const chargeRepository = {
    create: vi.fn(),
    save: vi.fn(),
    find: vi.fn(),
    findOne: vi.fn(),
    remove: vi.fn(),
    // The month's payments, as recorded-payments.ts reads them (raw rows).
    query: vi.fn(),
    manager: { transaction: vi.fn() },
  };
  // What a database transaction hands the service: the same mocks, by entity.
  const budgetRepository = {
    findOne: vi.fn(),
  };
  const transactionManager = {
    query: vi.fn(),
    update: vi.fn(),
    getRepository: (entity: unknown) =>
      new Map<unknown, unknown>([
        [Subscription, subscriptionRepository],
        [SubscriptionCharge, chargeRepository],
        [Transaction, transactionRepository],
        [Budget, budgetRepository],
      ]).get(entity),
  };
  const taxAssignmentService = {
    resolve: vi.fn(),
  };
  const workspaceRepository = {
    query: vi.fn(),
    findOne: vi.fn(),
  };
  const exchangeRatesService = {
    convert: vi.fn(),
    getRateOrNull: vi.fn(),
    workspaceCurrency: vi.fn().mockResolvedValue(null),
  };
  const auditService = {
    createEvent: vi.fn(),
  };
  const categoryRepository = {
    findOne: vi.fn(),
  };

  let service: SubscriptionsService;

  beforeEach(() => {
    vi.resetAllMocks();
    chargeRepository.manager.transaction.mockImplementation(async work => work(transactionManager));
    // The subscription's other payments, which say which charges are paid: none unless a test says so.
    chargeRepository.find.mockResolvedValue([]);
    chargeRepository.query.mockResolvedValue([]);
    service = new SubscriptionsService(
      subscriptionRepository as any,
      notificationsService as any,
      workspaceMemberRepository as any,
      decisionRepository as any,
      transactionRepository as any,
      chargeRepository as any,
      workspaceRepository as any,
      exchangeRatesService as any,
      auditService as any,
      categoryRepository as any,
      undefined,
      undefined,
      undefined,
      budgetRepository as any,
      taxAssignmentService as any,
    );
  });

  describe('getBusinessReport', () => {
    it('converts at today\'s rate, and gives a currency without one no monthly cost and names it (#787)', async () => {
      workspaceRepository.findOne.mockResolvedValue({ currency: 'EUR' });
      const sub = (vendorName: string, currency: string) => ({
        id: vendorName,
        vendorName,
        amount: 10,
        currency,
        frequency: SubscriptionFrequency.MONTHLY,
        status: SubscriptionStatus.ACTIVE,
        owner: null,
        ownerId: null,
      });
      subscriptionRepository.find.mockResolvedValue([sub('ACME Cloud', 'USD'), sub('ACME Mail', 'xts')]);
      exchangeRatesService.getRateOrNull.mockImplementation(async (from: string) =>
        from.toUpperCase() === 'USD' ? 0.5 : null,
      );

      const report = await service.getBusinessReport('workspace-1');

      expect(report.rows.map(row => row.monthlyCost)).toEqual([5, null]);
      expect(report.totalMonthlyCost).toBeNull();
      expect(report.byOwner[0].monthlyCost).toBeNull();
      expect(report.missingRates).toEqual(['XTS']);
      expect(exchangeRatesService.convert).not.toHaveBeenCalled();
    });

    it('names nothing when every currency has a rate', async () => {
      workspaceRepository.findOne.mockResolvedValue({ currency: 'EUR' });
      subscriptionRepository.find.mockResolvedValue([
        { id: 'a', vendorName: 'ACME Cloud', amount: 10, currency: 'USD', frequency: SubscriptionFrequency.MONTHLY, owner: null },
      ]);
      exchangeRatesService.getRateOrNull.mockResolvedValue(0.5);

      const report = await service.getBusinessReport('workspace-1');

      expect(report.totalMonthlyCost).toBe(5);
      expect(report.missingRates).toBeUndefined();
    });
  });

  describe('getSummary', () => {
    it('counts every charge due in the next 30 days and what they come to', async () => {
      const today = new Date();
      const inDays = (days: number) =>
        new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
      subscriptionRepository.find
        .mockResolvedValueOnce([
          // Weekly from today: today, +7, +14, +21, +28.
          { amount: 5, currency: 'USD', frequency: SubscriptionFrequency.WEEKLY, status: SubscriptionStatus.ACTIVE, nextChargeDate: inDays(0) },
          { amount: 20, currency: 'EUR', frequency: SubscriptionFrequency.MONTHLY, status: SubscriptionStatus.ACTIVE, nextChargeDate: inDays(10) },
          // Next charge beyond the window: not counted.
          { amount: 99, currency: 'USD', frequency: SubscriptionFrequency.ANNUAL, status: SubscriptionStatus.ACTIVE, nextChargeDate: inDays(45) },
        ])
        .mockResolvedValueOnce([])
        // The rows whose recorded savings are counted.
        .mockResolvedValueOnce([]);
      subscriptionRepository.count.mockResolvedValue(0);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });
      exchangeRatesService.getRateOrNull.mockResolvedValue(1.1);

      const result = await service.getSummary('workspace-1');

      expect(result.upcoming30DaysCount).toBe(6);
      expect(result.upcoming30DaysAmount).toBe(5 * 5 + 22);
    });

    it('normalizes active subscription costs to monthly and sums them', async () => {
      // First call lists active rows, the second lists detected ones.
      subscriptionRepository.find
        .mockResolvedValueOnce([
          {
            amount: 100,
            currency: 'USD',
            frequency: SubscriptionFrequency.MONTHLY,
            status: SubscriptionStatus.ACTIVE,
          },
        ])
        .mockResolvedValueOnce([])
        // The rows whose recorded savings are counted.
        .mockResolvedValueOnce([]);
      subscriptionRepository.count.mockResolvedValue(0);

      const result = await service.getSummary('workspace-1');

      expect(result).toEqual({
        totalMonthlyCost: 100,
        activeCount: 1,
        upcomingCount: 0,
        upcoming30DaysCount: 0,
        upcoming30DaysAmount: 0,
        priceChangeCount: 0,
        priceChangeYearlyEffect: 0,
        overdueReviewCount: 0,
        realizedAnnualSavings: 0,
        duplicateCount: 0,
      });
    });

    it('normalizes annual subscriptions to monthly cost', async () => {
      subscriptionRepository.find.mockResolvedValue([
        {
          amount: 1200,
          currency: 'KZT',
          frequency: SubscriptionFrequency.ANNUAL,
          status: SubscriptionStatus.ACTIVE,
        },
      ]);
      subscriptionRepository.count.mockResolvedValue(0);

      const result = await service.getSummary('workspace-1');

      expect(result.totalMonthlyCost).toBe(100);
    });

    it('counts weekly and biweekly plans as 52 and 26 charges a year over 12 months', async () => {
      const weekly = 12;
      subscriptionRepository.find.mockResolvedValue([
        { amount: weekly, currency: 'KZT', frequency: SubscriptionFrequency.WEEKLY, status: SubscriptionStatus.ACTIVE },
        { amount: weekly, currency: 'KZT', frequency: SubscriptionFrequency.BIWEEKLY, status: SubscriptionStatus.ACTIVE },
      ]);
      subscriptionRepository.count.mockResolvedValue(0);

      const result = await service.getSummary('workspace-1');

      expect(result.totalMonthlyCost).toBe((weekly * 52 + weekly * 26) / 12);
    });

    it('converts normalized monthly spend to the workspace currency', async () => {
      workspaceRepository.findOne.mockResolvedValue({ currency: 'EUR' });
      subscriptionRepository.find.mockResolvedValue([
        { amount: 100, currency: 'USD', frequency: SubscriptionFrequency.MONTHLY, status: SubscriptionStatus.ACTIVE },
      ]);
      subscriptionRepository.count.mockResolvedValue(0);
      exchangeRatesService.getRateOrNull.mockResolvedValue(0.9);

      const result = await service.getSummary('workspace-1');

      expect(exchangeRatesService.getRateOrNull).toHaveBeenCalledWith('USD', 'EUR', expect.any(Date), 'workspace-1');
      expect(result.totalMonthlyCost).toBe(90);
      expect(result.missingRates).toBeUndefined();
    });

    it('shows no money total for a currency without a rate, and names it (#787)', async () => {
      workspaceRepository.findOne.mockResolvedValue({ currency: 'EUR' });
      const inTenDays = new Date(Date.now() + 10 * 86_400_000);
      subscriptionRepository.find.mockImplementation(async ({ where }: { where: { status: string } }) =>
        where.status === SubscriptionStatus.ACTIVE
          ? [
              {
                amount: 100,
                currency: 'xts',
                frequency: SubscriptionFrequency.MONTHLY,
                status: SubscriptionStatus.ACTIVE,
                nextChargeDate: inTenDays,
                riskStatus: 'price_changed',
                detectionMeta: { priceChange: { yearlyDelta: 120 } },
              },
            ]
          : [],
      );
      subscriptionRepository.count.mockResolvedValue(0);
      exchangeRatesService.getRateOrNull.mockResolvedValue(null);

      const result = await service.getSummary('workspace-1');

      expect(result.totalMonthlyCost).toBeNull();
      expect(result.upcoming30DaysAmount).toBeNull();
      expect(result.priceChangeYearlyEffect).toBeNull();
      expect(result.activeCount).toBe(1);
      expect(result.missingRates).toEqual(['XTS']);
    });

    it('returns management KPIs for price changes, overdue reviews, and realized savings', async () => {
      subscriptionRepository.find.mockResolvedValue([
        {
          amount: 100,
          currency: 'USD',
          frequency: SubscriptionFrequency.MONTHLY,
          status: SubscriptionStatus.ACTIVE,
          reviewAt: new Date('2026-08-03T00:00:00.000Z'),
          riskStatus: 'price_changed',
          realizedAnnualSavings: 1_200,
        },
      ]);
      subscriptionRepository.count.mockResolvedValue(0);

      const result = await service.getSummary('workspace-1');

      expect(result).toMatchObject({
        totalMonthlyCost: 100,
        activeCount: 1,
        upcomingCount: 0,
        upcoming30DaysCount: 0,
        upcoming30DaysAmount: 0,
        priceChangeCount: 1,
        overdueReviewCount: 1,
        realizedAnnualSavings: 1_200,
      });
    });
  });

  describe('assignOwner', () => {
    it('assigns only a member of the current workspace and records the decision', async () => {
      const subscription = { id: 'subscription-1', workspaceId: 'workspace-1', ownerId: null };
      workspaceMemberRepository.findOne.mockResolvedValue({ userId: 'owner-1', workspaceId: 'workspace-1' });
      subscriptionRepository.findOne.mockResolvedValue(subscription);
      subscriptionRepository.save.mockResolvedValue({ ...subscription, ownerId: 'owner-1' });
      decisionRepository.create.mockImplementation(value => value);
      decisionRepository.save.mockImplementation(value => value);

      const result = await service.assignOwner('subscription-1', 'workspace-1', 'owner-1', 'actor-1');

      expect(workspaceMemberRepository.findOne).toHaveBeenCalledWith({
        where: { workspaceId: 'workspace-1', userId: 'owner-1' },
      });
      expect(subscriptionRepository.save).toHaveBeenCalledWith({ ...subscription, ownerId: 'owner-1' });
      expect(decisionRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ decision: 'owner_assigned', actorId: 'actor-1', ownerId: 'owner-1' }),
      );
      expect(result.ownerId).toBe('owner-1');
    });
  });

  describe('confirm', () => {
    it('records the detected transaction evidence as immutable charge history', async () => {
      const subscription = {
        id: 'subscription-1', workspaceId: 'workspace-1', status: SubscriptionStatus.DETECTED,
        amount: 100, currency: 'USD', frequency: SubscriptionFrequency.MONTHLY, nextChargeDate: new Date('2026-09-01'), detectionMeta: { transactionIds: ['tx-1'] },
      };
      subscriptionRepository.findOne.mockResolvedValue(subscription);
      subscriptionRepository.save.mockResolvedValue({ ...subscription, status: SubscriptionStatus.ACTIVE });
      transactionRepository.find.mockResolvedValue([{ id: 'tx-1', amount: 105, currency: 'USD', transactionDate: new Date('2026-08-01') }]);
      chargeRepository.findOne.mockResolvedValue(null);
      chargeRepository.create.mockImplementation(value => value);
      chargeRepository.save.mockImplementation(value => value);

      await service.confirm('subscription-1', 'workspace-1', 'user-1');

      expect(chargeRepository.save).toHaveBeenCalledWith(expect.objectContaining({
        transactionId: 'tx-1', subscriptionId: 'subscription-1', matchStatus: 'matched', expectedAmount: 100,
        // The August payment settles August's charge, not September's (#608).
        expectedDate: '2026-08-01',
      }));
    });

    it('flags a confirmed subscription when its transaction price changes materially', async () => {
      const subscription = {
        id: 'subscription-1', workspaceId: 'workspace-1', status: SubscriptionStatus.DETECTED,
        amount: 100, currency: 'USD', frequency: SubscriptionFrequency.MONTHLY, nextChargeDate: new Date('2026-09-01'), detectionMeta: { transactionIds: ['tx-1'] },
      };
      subscriptionRepository.findOne.mockResolvedValue(subscription);
      subscriptionRepository.save.mockImplementation(value => value);
      transactionRepository.find.mockResolvedValue([{ id: 'tx-1', amount: 120, currency: 'USD', transactionDate: new Date('2026-08-01') }]);
      chargeRepository.findOne.mockResolvedValue(null);
      chargeRepository.create.mockImplementation(value => value);
      chargeRepository.save.mockImplementation(value => value);

      await service.confirm('subscription-1', 'workspace-1', 'user-1');

      expect(chargeRepository.save).toHaveBeenCalledWith(expect.objectContaining({ matchStatus: 'price_changed' }));
      expect(subscriptionRepository.save).toHaveBeenLastCalledWith(expect.objectContaining({ riskStatus: 'price_changed' }));
    });
  });

  describe('getMonthStatus', () => {
    // The workspace here is on UTC: its today is the UTC day, whatever zone the machine is in.
    const daysFromToday = (days: number) => {
      const now = new Date();
      return new Date(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days);
    };
    const sub = (over: Record<string, unknown> = {}) => ({
      id: 'sub-1',
      amount: 10,
      currency: 'USD',
      frequency: SubscriptionFrequency.ANNUAL,
      nextChargeDate: daysFromToday(0),
      ...over,
    });

    beforeEach(() => {
      chargeRepository.find.mockResolvedValue([]);
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('reads only active subscriptions of the workspace', async () => {
      subscriptionRepository.find.mockResolvedValue([]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });

      await service.getMonthStatus('workspace-1');

      expect(subscriptionRepository.find).toHaveBeenCalledWith({
        where: { workspaceId: 'workspace-1', status: SubscriptionStatus.ACTIVE },
      });
    });

    it('tells a past month by what was charged in it, not by today’s subscriptions', async () => {
      const now = new Date();
      const past = new Date(now.getFullYear(), now.getMonth() - 2, 1);
      const month = `${past.getFullYear()}-${String(past.getMonth() + 1).padStart(2, '0')}`;
      // Cancelled since; active today but never charged that month: it is not in it.
      subscriptionRepository.find.mockResolvedValue([sub({ vendorName: 'Example Cloud' })]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });
      chargeRepository.query.mockResolvedValue([
        paymentRow({ id: 'c-1', subscriptionId: 'sub-9', amount: '7.50', price: '7.50', day: `${month}-04`, expectedDate: `${month}-04` }),
        paymentRow({ id: 'c-2', subscriptionId: 'sub-9', amount: '7.50', price: '7.50', day: `${month}-18`, expectedDate: `${month}-18` }),
      ]);

      const result = await service.getMonthStatus('workspace-1', month);

      expect(result.month).toBe(month);
      expect(result.paidCount).toBe(2);
      expect(result.paidAmount).toBe(15);
      expect(result.unpaidCount).toBe(0);
      expect(result.items).toEqual([
        {
          subscriptionId: 'sub-9',
          vendorName: 'ACME Radio',
          vendorDomain: null,
          amount: 15,
          paid: true,
          nextChargeDate: `${month}-18`,
          // A month that is over says what was paid, not what the price is now.
          payments: [{ currency: 'USD', amount: 15 }],
        },
      ]);
      expect(subscriptionRepository.find).not.toHaveBeenCalled();
    });

    it('shows a past month with no charges as empty', async () => {
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });
      subscriptionRepository.find.mockResolvedValue([sub()]);

      const result = await service.getMonthStatus('workspace-1', '2001-01');

      expect(result.items).toEqual([]);
      expect(result.paidCount + result.unpaidCount).toBe(0);
    });

    it('sums paid and unpaid charges in the workspace currency', async () => {
      // Mid-month, so yesterday's charge (paid at its price) and tomorrow's are both in it.
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-15T12:00:00Z') });
      const today = new Date();
      const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
      // A charge later this month exists unless today is the last day.
      const later = today.getDate() < lastDay ? 1 : 0;
      subscriptionRepository.find.mockResolvedValue([
        sub({ amount: 4, nextChargeDate: daysFromToday(-1) }),
        sub({ id: 'sub-2', currency: 'EUR', amount: 10, nextChargeDate: daysFromToday(later) }),
      ]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });
      exchangeRatesService.getRateOrNull.mockResolvedValue(1.1);

      const result = await service.getMonthStatus('workspace-1');

      expect(result.currency).toBe('USD');
      expect(result.paidAmount).toBe(later ? 4 : 15);
      expect(result.paidCount).toBe(later ? 1 : 2);
      expect(result.unpaidAmount).toBe(later ? 11 : 0);
      expect(result.unpaidCount).toBe(later);
      expect(result.missingRates).toBeUndefined();
    });

    it('shows no amount for a currency with no rate this month, and names it (#787)', async () => {
      subscriptionRepository.find.mockResolvedValue([
        sub({ amount: 4 }),
        sub({ id: 'sub-2', currency: 'xts', amount: 10 }),
      ]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });
      exchangeRatesService.getRateOrNull.mockResolvedValue(null);

      const result = await service.getMonthStatus('workspace-1');

      // Counted as it is, as the summary under the card does, and named.
      expect(result.paidAmount).toBeNull();
      expect(result.unpaidAmount).toBeNull();
      expect(result.missingRates).toEqual(['XTS']);
    });

    it('shows no amount for a charge with no rate in a past month, and names it (#787)', async () => {
      const now = new Date();
      const past = new Date(now.getFullYear(), now.getMonth() - 2, 1);
      const month = `${past.getFullYear()}-${String(past.getMonth() + 1).padStart(2, '0')}`;
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });
      chargeRepository.query.mockResolvedValue([
        paymentRow({ id: 'c-1', subscriptionId: 'sub-9', amount: '7.50', day: `${month}-04` }),
        paymentRow({ id: 'c-2', subscriptionId: 'sub-8', amount: '10', currency: 'xts', day: `${month}-18` }),
      ]);
      exchangeRatesService.getRateOrNull.mockResolvedValue(null);

      const result = await service.getMonthStatus('workspace-1', month);

      expect(result.paidAmount).toBeNull();
      expect(result.missingRates).toEqual(['XTS']);
    });

    it('lists each charged subscription, still to pay first', async () => {
      const today = new Date();
      const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
      // Needs a day left in the month for a charge still to come.
      if (today.getDate() === lastDay) return;
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-15T12:00:00Z') });
      subscriptionRepository.find.mockResolvedValue([
        // Charged yesterday: paid at its price. Today's would still be to come (#2104).
        sub({ vendorName: 'ACME Music', vendorDomain: 'acmemusic.com', amount: 4, nextChargeDate: daysFromToday(-1) }),
        sub({ id: 'sub-2', vendorName: 'Example Cloud', vendorDomain: null, amount: 9, nextChargeDate: daysFromToday(1) }),
        // Nothing this month: left out.
        sub({ id: 'sub-3', nextChargeDate: daysFromToday(200) }),
      ]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });

      const result = await service.getMonthStatus('workspace-1');

      expect(result.items).toEqual([
        expect.objectContaining({ subscriptionId: 'sub-2', vendorName: 'Example Cloud', vendorDomain: null, amount: 9, paid: false }),
        expect.objectContaining({ subscriptionId: 'sub-1', vendorName: 'ACME Music', vendorDomain: 'acmemusic.com', amount: 4, paid: true }),
      ]);
    });
  });

  describe('getMonthStatus: paid is what the linked payments came to (#1788)', () => {
    // Today on the workspace's (UTC) clock, as a local day the charge column holds.
    const now = new Date();
    const today = new Date(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const dayText = (date: Date) =>
      [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
    const todayText = dayText(today);
    const PRICE = 20;
    const ILS_TO_USD = 0.3;
    // Monthly, its charge due today: the linked payment settles it (by the date alone it is still to come).
    const radio = {
      id: 'sub-1',
      vendorName: 'Example Radio',
      vendorDomain: null,
      amount: PRICE,
      currency: 'USD',
      frequency: SubscriptionFrequency.MONTHLY,
      nextChargeDate: today,
    };
    const charge = (over: Record<string, unknown> = {}) =>
      paymentRow({ vendorName: 'Example Radio', day: todayText, expectedDate: todayText, ...over });
    const oneCharge = { price: { currency: 'USD', amount: PRICE }, settled: 1, withoutPayment: 0, toCome: 0 };

    beforeEach(() => {
      subscriptionRepository.find.mockResolvedValue([radio]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });
      exchangeRatesService.getRateOrNull.mockResolvedValue(ILS_TO_USD);
    });

    it('a payment in another currency is paid at what it came to, beside the price', async () => {
      const PAID_ILS = 50;
      chargeRepository.query.mockResolvedValue([charge({ amount: String(PAID_ILS), currency: 'ILS' })]);

      const result = await service.getMonthStatus('workspace-1');

      expect(result.paidAmount).toBe(PAID_ILS * ILS_TO_USD);
      expect(result.paidCount).toBe(1);
      expect(result.unpaidCount).toBe(0);
      expect(result.paidByCurrency).toEqual([{ currency: 'ILS', amount: PAID_ILS }]);
      expect(result.items).toEqual([
        expect.objectContaining({
          subscriptionId: 'sub-1',
          amount: PAID_ILS * ILS_TO_USD,
          paid: true,
          payments: [{ currency: 'ILS', amount: PAID_ILS }],
          charges: oneCharge,
        }),
      ]);
      // Only this workspace's payments are read.
      expect(chargeRepository.query).toHaveBeenCalledWith(
        expect.stringContaining('c.workspace_id = $1'),
        ['workspace-1', expect.any(String), expect.any(String)],
      );
    });

    it('a new price is paid at the new price', async () => {
      const NEW_PRICE = 25;
      chargeRepository.query.mockResolvedValue([charge({ amount: String(NEW_PRICE) })]);

      const result = await service.getMonthStatus('workspace-1');

      expect(result.paidAmount).toBe(NEW_PRICE);
      expect(result.items[0]).toEqual(expect.objectContaining({ amount: NEW_PRICE, paid: true, charges: oneCharge }));
    });

    it('a part payment is paid at what was paid', async () => {
      const PART = 10;
      chargeRepository.query.mockResolvedValue([charge({ amount: String(PART) })]);

      const result = await service.getMonthStatus('workspace-1');

      expect(result.paidAmount).toBe(PART);
      expect(result.unpaidAmount).toBe(0);
      expect(result.items[0]).toEqual(expect.objectContaining({ amount: PART, paid: true, charges: oneCharge }));
    });

    it('two payments of one charge both count, and settle the charge once', async () => {
      chargeRepository.query.mockResolvedValue([charge(), charge({ id: 'charge-2' })]);

      const result = await service.getMonthStatus('workspace-1');

      expect(result.paidAmount).toBe(PRICE * 2);
      expect(result.paidCount).toBe(2);
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toEqual(
        expect.objectContaining({ amount: PRICE * 2, payments: [{ currency: 'USD', amount: PRICE * 2 }], charges: oneCharge }),
      );
    });

    it('names the price as it is today, in the currency it is in today', async () => {
      // Was €10 when paid; the subscription is $11 now.
      const PRICE_NOW = 11;
      const PAID_EUR = 10;
      const EUR_TO_USD = 1.1;
      exchangeRatesService.getRateOrNull.mockResolvedValue(EUR_TO_USD);
      subscriptionRepository.find.mockResolvedValue([{ ...radio, amount: PRICE_NOW }]);
      chargeRepository.query.mockResolvedValue([
        charge({ amount: String(PAID_EUR), currency: 'EUR', price: String(PRICE_NOW), priceCurrency: 'usd' }),
      ]);

      const result = await service.getMonthStatus('workspace-1');

      expect(result.items[0].charges?.price).toEqual({ currency: 'USD', amount: PRICE_NOW });
      expect(result.items[0].payments).toEqual([{ currency: 'EUR', amount: PAID_EUR }]);
    });

    it('says what a row is made of when only some charges have a payment', async () => {
      // $5 a week; on Sunday 29 March its five March charges have gone by, one paid $6.
      const WEEKLY = 5;
      const PAID = 6;
      const day = new Date(2026, 2, 29);
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(Date.UTC(2026, 2, 29, 12)));
      try {
        subscriptionRepository.find.mockResolvedValue([
          { ...radio, amount: WEEKLY, frequency: SubscriptionFrequency.WEEKLY, nextChargeDate: day },
        ]);
        chargeRepository.query.mockResolvedValue([
          charge({ amount: String(PAID), price: String(WEEKLY), day: '2026-03-29', expectedDate: '2026-03-29' }),
        ]);

        const result = await service.getMonthStatus('workspace-1');

        // $26: the $6 payment and four charges with none, counted at $5 (#1693), and the row says so.
        expect(result.items).toEqual([
          expect.objectContaining({
            amount: PAID + 4 * WEEKLY,
            paid: true,
            payments: [{ currency: 'USD', amount: PAID }],
            charges: { price: { currency: 'USD', amount: WEEKLY }, settled: 1, withoutPayment: 4, toCome: 0 },
          }),
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    /** The status on a day of March 2026 with `rows` as its payments. */
    const inMarch = async (day: number, sub: Record<string, unknown>, rows: Record<string, unknown>[]) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(Date.UTC(2026, 2, day, 12)));
      try {
        subscriptionRepository.find.mockResolvedValue([{ ...radio, ...sub }]);
        chargeRepository.query.mockResolvedValue(
          rows.map((row, index) => charge({ id: `charge-${index}`, frequency: sub.frequency ?? radio.frequency, ...row })),
        );
        return await service.getMonthStatus('workspace-1');
      } finally {
        vi.useRealTimers();
      }
    };

    it.each([
      // Sundays in March 2026: 1, 8, 15, 22, 29.
      { on: 22, withoutPayment: 3, toCome: 1 },
      { on: 1, withoutPayment: 0, toCome: 4 },
    ])('two payments of one weekly charge on March $on take no other charge out', async ({ on, withoutPayment, toCome }) => {
      const PARTS = [12, 8];
      const day = `2026-03-${String(on).padStart(2, '0')}`;
      const weekly = { frequency: SubscriptionFrequency.WEEKLY, nextChargeDate: new Date(2026, 2, on) };

      const whole = await inMarch(on, weekly, [{ day, expectedDate: day }]);
      const split = await inMarch(on, weekly, PARTS.map(part => ({ amount: String(part), day, expectedDate: day })));

      for (const status of [whole, split]) {
        expect(status.paidAmount).toBe(PRICE * (1 + withoutPayment));
        expect(status.unpaidAmount).toBe(PRICE * toCome);
        expect(status.items).toEqual([
          expect.objectContaining({
            amount: PRICE * 5,
            charges: { ...oneCharge, withoutPayment, toCome },
          }),
        ]);
      }
    });

    it("a late payment of last month's charge leaves this month's to come", async () => {
      const result = await inMarch(3, { nextChargeDate: new Date(2026, 2, 28) }, [
        { day: '2026-03-02', expectedDate: '2026-02-28' },
      ]);

      expect(result).toEqual(expect.objectContaining({ paidAmount: PRICE, unpaidAmount: PRICE, unpaidCount: 1 }));
      expect(result.items).toEqual([
        expect.objectContaining({ amount: PRICE * 2, paid: false, charges: { ...oneCharge, toCome: 1 } }),
      ]);
    });

    describe('a charge of this month paid in another one', () => {
      // Billed on 1 March, paid on 27 February.
      const FIRST = { day: '2026-02-27', expectedDate: '2026-03-01' };
      const next = { nextChargeDate: new Date(2026, 4, 1) };

      it('is not counted again when the next charge is paid early too', async () => {
        const result = await inMarch(30, next, [FIRST, { day: '2026-03-30', expectedDate: '2026-04-01' }]);

        expect(result).toEqual(
          expect.objectContaining({ paidAmount: PRICE, paidCount: 1, unpaidAmount: 0, unpaidCount: 0 }),
        );
        expect(result.paidByCurrency).toEqual([{ currency: 'USD', amount: PRICE }]);
        expect(result.items).toEqual([
          expect.objectContaining({ amount: PRICE, paid: true, charges: oneCharge }),
        ]);
      });

      it('leaves nothing in this month, where nothing was spent', async () => {
        const result = await inMarch(10, next, [FIRST]);

        expect(result).toEqual(
          expect.objectContaining({ paidAmount: 0, paidCount: 0, unpaidAmount: 0, unpaidCount: 0, items: [] }),
        );
      });

      it("is not mistaken for last month's late payment booked against this month's charge (#608)", async () => {
        // Due on 2 February and paid a day late, but booked against 2 March.
        const late = { day: '2026-02-03', expectedDate: '2026-03-02', nextChargeDate: '2026-04-02' };

        const result = await inMarch(1, { nextChargeDate: new Date(2026, 2, 2) }, [late]);

        expect(result).toEqual(expect.objectContaining({ paidAmount: 0, unpaidAmount: PRICE, unpaidCount: 1 }));
      });

      it('closes only its own charge, and asks no rate for a payment it does not show', async () => {
        exchangeRatesService.getRateOrNull.mockResolvedValue(null);
        const weekly = { frequency: SubscriptionFrequency.WEEKLY, nextChargeDate: new Date(2026, 2, 8) };

        const result = await inMarch(3, weekly, [{ ...FIRST, amount: '70', currency: 'ILS' }]);

        // Sundays 8, 15, 22 and 29 March are still to come.
        expect(result.missingRates).toBeUndefined();
        expect(result.paidAmount).toBe(0);
        expect(result.unpaidAmount).toBe(PRICE * 4);
        expect(result.items[0].charges).toEqual({ ...oneCharge, settled: 0, toCome: 4 });
      });
    });

    it('a payment whose row was moved to another month settles the charge nearest its new day', async () => {
      // Booked on 10 February, its date corrected to 10 March since: the stored charge is still February's.
      const result = await inMarch(20, { nextChargeDate: new Date(2026, 3, 10) }, [
        {
          day: '2026-03-10',
          expectedDate: '2026-02-10',
          moved: true,
          nextChargeDate: '2026-04-10',
          frequency: SubscriptionFrequency.MONTHLY,
        },
      ]);

      expect(result).toEqual(expect.objectContaining({ paidAmount: PRICE, paidCount: 1, unpaidCount: 0 }));
      expect(result.items).toEqual([expect.objectContaining({ amount: PRICE, paid: true, charges: oneCharge })]);
    });

    it('reads the same once the month is over, less what the price is today', async () => {
      const PAID_ILS = 50;
      chargeRepository.query.mockResolvedValue([charge({ amount: String(PAID_ILS), currency: 'ILS' })]);
      const running = await service.getMonthStatus('workspace-1');
      const next = new Date(today.getFullYear(), today.getMonth() + 1, 15);
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(next);
      try {
        const over = await service.getMonthStatus('workspace-1', todayText.slice(0, 7));
        expect(over.paidAmount).toBe(running.paidAmount);
        expect(over.items).toEqual(
          running.items.map(({ charges: _charges, ...item }) => ({ ...item, nextChargeDate: todayText })),
        );
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("getMonthStatus under the workspace's month", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('splits the running month by its own days, not the calendar month', async () => {
      // 9 November under day 15: the running month is "October", 15 Oct – 14 Nov.
      vi.useFakeTimers({ now: new Date(2026, 10, 9, 12), toFake: ['Date'] });
      const payPeriods = {
        contextFor: vi.fn(async () => ({
          monthStart: { kind: 'day', day: 15 },
          salary: null,
          holidays: [],
          holidayCountry: null,
        })),
      };
      const shifted = new SubscriptionsService(
        subscriptionRepository as any,
        notificationsService as any,
        workspaceMemberRepository as any,
        decisionRepository as any,
        transactionRepository as any,
        chargeRepository as any,
        workspaceRepository as any,
        exchangeRatesService as any,
        auditService as any,
        categoryRepository as any,
        undefined,
        undefined,
        undefined,
        budgetRepository as any,
        taxAssignmentService as any,
        payPeriods as any,
      );
      chargeRepository.find.mockResolvedValue([]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });
      // Monthly on the 20th: 20 October falls in "October" and is paid; by the
      // calendar it would be 20 November, still to pay.
      subscriptionRepository.find.mockResolvedValue([
        {
          id: 'sub-1',
          vendorName: 'ACME Cloud - Storage',
          vendorDomain: null,
          amount: 9,
          currency: 'USD',
          frequency: SubscriptionFrequency.MONTHLY,
          nextChargeDate: new Date(2026, 10, 20),
        },
      ]);

      const result = await shifted.getMonthStatus('workspace-1');

      expect(result.month).toBe('2026-10');
      expect(result.paidCount).toBe(1);
      expect(result.unpaidCount).toBe(0);
    });

    it('counts a plan billed on the 31st paid from a next charge clamped to 30 Apr (#1842)', async () => {
      // 10 April under a month that starts on its last day: the running month is 31 Mar - 29 Apr.
      vi.useFakeTimers({ now: new Date(2027, 3, 10, 12), toFake: ['Date'] });
      const payPeriods = {
        contextFor: vi.fn(async () => ({
          monthStart: { kind: 'day', day: 31 },
          salary: null,
          holidays: [],
          holidayCountry: null,
        })),
      };
      const lastDayMonth = new SubscriptionsService(
        subscriptionRepository as any,
        notificationsService as any,
        workspaceMemberRepository as any,
        decisionRepository as any,
        transactionRepository as any,
        chargeRepository as any,
        workspaceRepository as any,
        exchangeRatesService as any,
        auditService as any,
        categoryRepository as any,
        undefined,
        undefined,
        undefined,
        budgetRepository as any,
        taxAssignmentService as any,
        payPeriods as any,
      );
      chargeRepository.find.mockResolvedValue([]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });
      // Charged on 31 Mar, which rolled the next charge to 30 Apr, clamped from the 31st.
      subscriptionRepository.find.mockResolvedValue([
        {
          id: 'sub-1',
          vendorName: 'ACME Cloud - Storage',
          vendorDomain: null,
          amount: 9,
          currency: 'USD',
          frequency: SubscriptionFrequency.MONTHLY,
          billingDay: 31,
          nextChargeDate: new Date(2027, 3, 30),
        },
      ]);

      const result = await lastDayMonth.getMonthStatus('workspace-1');

      expect(result.paidCount).toBe(1);
      expect(result.unpaidCount).toBe(0);
      expect(result.items).toEqual([expect.objectContaining({ subscriptionId: 'sub-1', paid: true })]);
    });
  });

  describe('recorded payments', () => {
    const subscription = (over: Record<string, unknown> = {}) => ({
      id: 'sub-1',
      workspaceId: 'workspace-1',
      vendorName: 'ACME Music',
      amount: '9.99',
      currency: 'EUR',
      frequency: SubscriptionFrequency.MONTHLY,
      status: SubscriptionStatus.ACTIVE,
      nextChargeDate: '2026-10-05',
      lastChargeDate: '2026-09-05',
      riskStatus: 'none',
      detectionMeta: null,
      ...over,
    });
    const bankRow = {
      id: 'tx-1',
      workspaceId: 'workspace-1',
      amount: '-10.19',
      currency: 'EUR',
      transactionDate: '2026-10-07',
    };

    beforeEach(() => {
      subscriptionRepository.save.mockImplementation(async value => value);
      chargeRepository.create.mockImplementation(value => value);
      chargeRepository.save.mockImplementation(async value => ({
        id: 'charge-1',
        createdAt: new Date('2026-10-08T10:00:00.000Z'),
        ...value,
      }));
    });

    it('records a payment by hand at the subscription price and moves the next charge past it', async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription());

      const row = await service.recordCharge('sub-1', 'workspace-1', 'user-1', {
        chargeDate: '2026-10-06',
      });

      expect(subscriptionRepository.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'sub-1', workspaceId: 'workspace-1' } }),
      );
      expect(row).toEqual({
        id: 'charge-1',
        transactionId: null,
        amount: '9.99',
        currency: 'EUR',
        chargeDate: '2026-10-06',
        expectedAmount: '9.99',
        expectedDate: '2026-10-05',
        matchStatus: 'matched',
        createdAt: '2026-10-08T10:00:00.000Z',
      });
      expect(subscriptionRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ lastChargeDate: '2026-10-06', nextChargeDate: '2026-11-06' }),
      );
      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          entityType: EntityType.SUBSCRIPTION,
          entityId: 'sub-1',
          meta: expect.objectContaining({ change: 'charge_recorded' }),
        }),
      );
    });

    it("takes a payment before this month's charge as that charge, paid early (#1361)", async () => {
      // Added this month: the charge before it was never owed.
      subscriptionRepository.findOne.mockResolvedValue(
        subscription({ nextChargeDate: '2026-10-20', createdAt: new Date('2026-10-01T12:00:00') }),
      );

      await service.recordCharge('sub-1', 'workspace-1', 'user-1', {
        chargeDate: '2026-10-06',
        amount: 12,
      });

      expect(chargeRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 12, matchStatus: 'price_changed' }),
      );
      expect(subscriptionRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ nextChargeDate: '2026-11-20', riskStatus: 'price_changed' }),
      );
    });

    it('keeps a next charge in a later month: the payment settled an earlier one', async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription({ nextChargeDate: '2026-11-03' }));

      await service.recordCharge('sub-1', 'workspace-1', 'user-1', { chargeDate: '2026-10-06' });

      expect(subscriptionRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ lastChargeDate: '2026-10-06', nextChargeDate: '2026-11-03' }),
      );
    });

    it("books a receipt from a period back at its own date and currency, leaving the next charge owed", async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription());

      const row = await service.recordCharge('sub-1', 'workspace-1', 'user-1', {
        chargeDate: '2026-09-04',
        amount: 42,
        currency: 'ils',
      });

      expect(row).toEqual(
        expect.objectContaining({
          amount: '42.00',
          currency: 'ILS',
          chargeDate: '2026-09-04',
          // The September charge it paid, not October's: that one is still to come.
          expectedDate: '2026-09-05',
          matchStatus: 'matched',
        }),
      );
      expect(subscriptionRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ lastChargeDate: '2026-09-05', nextChargeDate: '2026-10-05' }),
      );
    });

    it('needs a date when no bank row is given', async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription());

      await expect(
        service.recordCharge('sub-1', 'workspace-1', 'user-1', {}),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(chargeRepository.save).not.toHaveBeenCalled();
    });

    it('answers 404 for a subscription of another workspace', async () => {
      subscriptionRepository.findOne.mockResolvedValue(null);

      await expect(
        service.recordCharge('sub-1', 'workspace-1', 'user-1', { chargeDate: '2026-10-06' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('takes the date, amount and currency of a bank row', async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription());
      transactionRepository.findOne.mockResolvedValue(bankRow);
      chargeRepository.findOne.mockResolvedValue(null);

      const row = await service.recordCharge('sub-1', 'workspace-1', 'user-1', {
        transactionId: 'tx-1',
      });

      expect(transactionRepository.findOne).toHaveBeenCalledWith({
        where: { id: 'tx-1', workspaceId: 'workspace-1' },
      });
      expect(row).toEqual(
        expect.objectContaining({
          transactionId: 'tx-1',
          amount: '10.19',
          currency: 'EUR',
          chargeDate: '2026-10-07',
          matchStatus: 'matched',
        }),
      );
    });

    it('never calls a payment in another currency a price change', async () => {
      // A euro plan billed in another currency: the figure moves with the rate, not the price.
      subscriptionRepository.findOne.mockResolvedValue(subscription());
      transactionRepository.findOne.mockResolvedValue({ ...bankRow, amount: '-37.40', currency: 'ILS' });
      chargeRepository.findOne.mockResolvedValue(null);

      const row = await service.recordCharge('sub-1', 'workspace-1', 'user-1', {
        transactionId: 'tx-1',
      });

      expect(row).toEqual(expect.objectContaining({ currency: 'ILS', matchStatus: 'matched' }));
      expect(subscriptionRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ riskStatus: 'none', detectionMeta: null }),
      );
    });

    it('refuses a bank row that is already a payment', async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription());
      transactionRepository.findOne.mockResolvedValue(bankRow);
      chargeRepository.findOne.mockResolvedValue({ id: 'charge-other', transactionId: 'tx-1' });

      await expect(
        service.recordCharge('sub-1', 'workspace-1', 'user-1', { transactionId: 'tx-1' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(chargeRepository.save).not.toHaveBeenCalled();
    });

    it("treats another workspace's bank row as not found", async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription());
      // Looked up with the caller's workspace, the other workspace's row is not there.
      transactionRepository.findOne.mockResolvedValue(null);

      await expect(
        service.recordCharge('sub-1', 'workspace-1', 'user-1', { transactionId: 'tx-other' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(transactionRepository.findOne).toHaveBeenCalledWith({
        where: { id: 'tx-other', workspaceId: 'workspace-1' },
      });
      expect(chargeRepository.save).not.toHaveBeenCalled();
    });

    it('links a payment to its bank row, which gives it its date and amount', async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription());
      chargeRepository.findOne
        .mockResolvedValueOnce({
          id: 'charge-1',
          subscriptionId: 'sub-1',
          workspaceId: 'workspace-1',
          transactionId: null,
          amount: '9.99',
          currency: 'EUR',
          chargeDate: '2026-10-06',
          expectedAmount: '9.99',
          expectedDate: '2026-10-05',
          matchStatus: 'matched',
          createdAt: new Date('2026-10-08T10:00:00.000Z'),
        })
        .mockResolvedValueOnce(null);
      transactionRepository.findOne.mockResolvedValue(bankRow);
      chargeRepository.save.mockImplementation(async value => value);

      const row = await service.linkCharge('sub-1', 'charge-1', 'workspace-1', 'user-1', {
        transactionId: 'tx-1',
      });

      expect(chargeRepository.findOne).toHaveBeenNthCalledWith(1, {
        where: { id: 'charge-1', subscriptionId: 'sub-1', workspaceId: 'workspace-1' },
      });
      expect(row).toEqual(
        expect.objectContaining({
          id: 'charge-1',
          transactionId: 'tx-1',
          amount: '10.19',
          chargeDate: '2026-10-07',
        }),
      );
      expect(subscriptionRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ lastChargeDate: '2026-10-07', nextChargeDate: '2026-11-07' }),
      );
    });

    it('linked to a bank row of the period before, an early payment owes its charge again', async () => {
      // Recorded by hand on 13 Oct as the 20 Oct charge paid early; the 20 Sep one was paid.
      subscriptionRepository.findOne.mockResolvedValue(
        subscription({ nextChargeDate: '2026-11-20', lastChargeDate: '2026-10-13' }),
      );
      chargeRepository.find.mockResolvedValue([
        { id: 'charge-0', chargeDate: '2026-09-20', expectedDate: '2026-09-20' },
        { id: 'charge-1', chargeDate: '2026-10-13', expectedDate: '2026-10-20' },
      ]);
      chargeRepository.findOne
        .mockResolvedValueOnce({
          id: 'charge-1',
          subscriptionId: 'sub-1',
          workspaceId: 'workspace-1',
          transactionId: null,
          amount: '9.99',
          currency: 'EUR',
          chargeDate: '2026-10-13',
          expectedAmount: '9.99',
          expectedDate: '2026-10-20',
          matchStatus: 'matched',
          createdAt: new Date('2026-10-13T10:00:00.000Z'),
        })
        .mockResolvedValueOnce(null);
      transactionRepository.findOne.mockResolvedValue({ ...bankRow, transactionDate: '2026-09-22' });
      chargeRepository.save.mockImplementation(async value => value);

      const row = await service.linkCharge('sub-1', 'charge-1', 'workspace-1', 'user-1', {
        transactionId: 'tx-1',
      });

      expect(row).toEqual(
        expect.objectContaining({ chargeDate: '2026-09-22', expectedDate: '2026-09-20' }),
      );
      expect(subscriptionRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ nextChargeDate: '2026-10-20' }),
      );
    });

    it('removes a payment and takes the last charge date from the ones left', async () => {
      subscriptionRepository.findOne.mockResolvedValue(
        subscription({ lastChargeDate: '2026-10-06' }),
      );
      chargeRepository.findOne
        .mockResolvedValueOnce({ id: 'charge-1', chargeDate: '2026-10-06', amount: '9.99' })
        .mockResolvedValueOnce({ id: 'charge-0', chargeDate: '2026-09-05', amount: '9.99' });

      await service.removeCharge('sub-1', 'charge-1', 'workspace-1', 'user-1');

      expect(chargeRepository.remove).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'charge-1' }),
      );
      expect(subscriptionRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ lastChargeDate: '2026-09-05', nextChargeDate: '2026-10-05' }),
      );
    });

    it('clears the last charge date when no payment is left', async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription());
      chargeRepository.findOne
        .mockResolvedValueOnce({ id: 'charge-1', chargeDate: '2026-09-05', amount: '9.99' })
        .mockResolvedValueOnce(null);

      await service.removeCharge('sub-1', 'charge-1', 'workspace-1', 'user-1');

      expect(subscriptionRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ lastChargeDate: null }),
      );
    });

    describe('payee rules', () => {
      const payeeId = 'payee-acme-music';
      const ruleWrites = () =>
        transactionManager.query.mock.calls.filter(([sql]) => /subscription_payees/.test(sql));

      it("a bank row picked for a payment teaches the subscription the row's payee", async () => {
        subscriptionRepository.findOne.mockResolvedValue(subscription());
        transactionRepository.findOne.mockResolvedValue({ ...bankRow, payeeId });
        chargeRepository.findOne.mockResolvedValue(null);

        await service.recordCharge('sub-1', 'workspace-1', 'user-1', { transactionId: 'tx-1' });

        expect(ruleWrites()).toEqual([
          [expect.stringMatching(/INSERT INTO subscription_payees[\s\S]*ON CONFLICT/), ['workspace-1', 'sub-1', payeeId]],
        ]);
      });

      it('linking a payment to its bank row teaches the payee too', async () => {
        subscriptionRepository.findOne.mockResolvedValue(subscription());
        chargeRepository.findOne
          .mockResolvedValueOnce({ id: 'charge-1', transactionId: null, expectedAmount: '9.99' })
          .mockResolvedValueOnce(null);
        transactionRepository.findOne.mockResolvedValue({ ...bankRow, payeeId });
        chargeRepository.save.mockImplementation(async value => ({ createdAt: new Date(), ...value }));

        await service.linkCharge('sub-1', 'charge-1', 'workspace-1', 'user-1', {
          transactionId: 'tx-1',
        });

        expect(ruleWrites()).toEqual([
          [expect.stringContaining('INSERT INTO subscription_payees'), ['workspace-1', 'sub-1', payeeId]],
        ]);
      });

      it('a payment typed in by hand, or a row without a payee, teaches nothing', async () => {
        subscriptionRepository.findOne.mockResolvedValue(subscription());
        await service.recordCharge('sub-1', 'workspace-1', 'user-1', { chargeDate: '2026-10-06' });

        transactionRepository.findOne.mockResolvedValue({ ...bankRow, payeeId: null });
        chargeRepository.findOne.mockResolvedValue(null);
        await service.recordCharge('sub-1', 'workspace-1', 'user-1', { transactionId: 'tx-1' });

        expect(ruleWrites()).toEqual([]);
      });

      it('removing a payment of a bank row forgets its payee only when no other payment of it is left', async () => {
        subscriptionRepository.findOne.mockResolvedValue(subscription());
        chargeRepository.findOne
          .mockResolvedValueOnce({ id: 'charge-1', transactionId: 'tx-1', chargeDate: '2026-10-07', amount: '10.19' })
          .mockResolvedValueOnce(null);

        await service.removeCharge('sub-1', 'charge-1', 'workspace-1', 'user-1');

        expect(ruleWrites()).toEqual([
          [
            expect.stringMatching(/DELETE FROM subscription_payees[\s\S]*NOT EXISTS/),
            ['workspace-1', 'sub-1', 'tx-1'],
          ],
        ]);
      });

      it('removing a payment typed in by hand leaves the rules alone', async () => {
        subscriptionRepository.findOne.mockResolvedValue(subscription());
        chargeRepository.findOne
          .mockResolvedValueOnce({ id: 'charge-1', transactionId: null, chargeDate: '2026-10-06', amount: '9.99' })
          .mockResolvedValueOnce(null);

        await service.removeCharge('sub-1', 'charge-1', 'workspace-1', 'user-1');

        expect(ruleWrites()).toEqual([]);
      });

      it('confirming a detection books its rows without teaching a rule', async () => {
        subscriptionRepository.findOne.mockResolvedValue(
          subscription({ status: SubscriptionStatus.DETECTED, detectionMeta: { transactionIds: ['tx-1'] } }),
        );
        transactionRepository.find.mockResolvedValue([{ ...bankRow, payeeId }]);
        chargeRepository.findOne.mockResolvedValue(null);

        await service.confirm('sub-1', 'workspace-1', 'user-1');

        expect(chargeRepository.save).toHaveBeenCalled();
        expect(ruleWrites()).toEqual([]);
      });
    });

    it('answers 404 for a payment that is not one of this subscription', async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription());
      chargeRepository.findOne.mockResolvedValue(null);

      await expect(
        service.removeCharge('sub-1', 'charge-x', 'workspace-1', 'user-1'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(chargeRepository.remove).not.toHaveBeenCalled();
    });

    it('counts a payment recorded this month as paid', async () => {
      const today = new Date();
      const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
      // Needs a day left in the month for a charge still to come by date.
      if (today.getDate() === lastDay) return;
      const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
      subscriptionRepository.find.mockResolvedValue([
        subscription({ amount: 9.99, currency: 'USD', nextChargeDate: tomorrow }),
      ]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });
      const day = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
      chargeRepository.query.mockResolvedValue([
        paymentRow({ vendorName: 'ACME Music', amount: '9.99', price: '9.99', day, expectedDate: day }),
      ]);

      const result = await service.getMonthStatus('workspace-1');

      expect(chargeRepository.query).toHaveBeenCalledWith(
        expect.stringContaining('c.workspace_id = $1'),
        ['workspace-1', expect.any(String), expect.any(String)],
      );
      expect(result).toEqual(
        expect.objectContaining({ paidCount: 1, paidAmount: 9.99, unpaidCount: 0, unpaidAmount: 0 }),
      );
      expect(result.paidByCurrency).toEqual([{ currency: 'USD', amount: 9.99 }]);
      expect(result.unpaidByCurrency).toEqual([]);
      expect(result.items).toEqual([
        expect.objectContaining({ subscriptionId: 'sub-1', paid: true }),
      ]);
    });

    it("lists the vendor's own bank rows first, then the newest, redacting private ones", async () => {
      const bankRowOf = (over: Record<string, unknown>) => ({
        vendorNormalized: null,
        amount: '-9.99',
        currency: 'EUR',
        isPrivate: false,
        ownerMemberId: null,
        ...over,
      });
      const rows = [
        bankRowOf({ id: 'tx-new', counterpartyName: 'Example Cloud', transactionDate: '2026-10-09' }),
        bankRowOf({ id: 'tx-acme', counterpartyName: 'ACME-MUSIC*SUB 1234', transactionDate: '2026-09-05' }),
        // Someone else's private row: never a vendor match, and its payee is hidden.
        bankRowOf({
          id: 'tx-private',
          counterpartyName: 'ACME Music',
          transactionDate: '2026-10-01',
          isPrivate: true,
          ownerMemberId: 'member-2',
        }),
        // The normalized vendor wins over the bank's text; "acme" is the first word.
        bankRowOf({
          id: 'tx-old',
          counterpartyName: 'Corner Shop',
          vendorNormalized: 'acme',
          transactionDate: '2026-08-01',
          amount: '-3.00',
        }),
      ];
      const builder = {
        leftJoin: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getMany: vi.fn().mockResolvedValue(rows),
      };
      transactionRepository.createQueryBuilder.mockReturnValue(builder);

      const result = await service.getChargeCandidates(
        'workspace-1',
        { vendorName: 'ACME Music', statementId: 'statement-1' },
        'member-1',
      );

      expect(builder.where).toHaveBeenCalledWith('tx.workspaceId = :workspaceId', {
        workspaceId: 'workspace-1',
      });
      expect(builder.andWhere).toHaveBeenCalledWith('tx.statementId = :statementId', {
        statementId: 'statement-1',
      });
      expect(result.map(row => [row.transactionId, row.matchesVendor])).toEqual([
        ['tx-acme', true],
        ['tx-old', true],
        ['tx-new', false],
        ['tx-private', false],
      ]);
      expect(result.find(row => row.transactionId === 'tx-private')?.counterpartyName).toBe('—');
      expect(result[0]).toEqual({
        transactionId: 'tx-acme',
        counterpartyName: 'ACME-MUSIC*SUB 1234',
        transactionDate: '2026-09-05',
        amount: 9.99,
        currency: 'EUR',
        matchesVendor: true,
      });
    });
  });

  describe('getChargeCalendar', () => {
    const sub = (over: Record<string, unknown> = {}) => ({
      id: 'sub-1',
      vendorName: 'Netflix',
      vendorDomain: 'netflix.com',
      amount: 100,
      currency: 'USD',
      frequency: SubscriptionFrequency.MONTHLY,
      nextChargeDate: new Date(),
      ...over,
    });

    it('reads only active subscriptions of the workspace', async () => {
      subscriptionRepository.find.mockResolvedValue([]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });

      await service.getChargeCalendar('workspace-1', 6);

      expect(subscriptionRepository.find).toHaveBeenCalledWith({
        where: { workspaceId: 'workspace-1', status: SubscriptionStatus.ACTIVE },
      });
    });

    it('converts foreign currencies into the workspace currency', async () => {
      subscriptionRepository.find.mockResolvedValue([sub({ currency: 'EUR', amount: 10 })]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });
      exchangeRatesService.getRateOrNull.mockResolvedValue(1.1);

      const result = await service.getChargeCalendar('workspace-1', 2);

      expect(exchangeRatesService.getRateOrNull).toHaveBeenCalledWith('EUR', 'USD', expect.any(Date), 'workspace-1');
      expect(result.currency).toBe('USD');
      expect(result.rows[0].amounts).toEqual([11, 11]);
      expect(result.missingRates).toBeUndefined();
    });

    it('leaves a plan without a rate null and names its currency (#787)', async () => {
      subscriptionRepository.find.mockResolvedValue([sub({ currency: 'xts', amount: 10 })]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });
      exchangeRatesService.getRateOrNull.mockResolvedValue(null);

      const result = await service.getChargeCalendar('workspace-1', 2);

      expect(result.rows[0].amounts).toEqual([null, null]);
      expect(result.monthTotals).toEqual([null, null]);
      expect(result.missingRates).toEqual(['XTS']);
    });

    it('drops subscriptions with no charge date', async () => {
      subscriptionRepository.find.mockResolvedValue([sub({ nextChargeDate: null })]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });

      const result = await service.getChargeCalendar('workspace-1', 3);

      expect(result.rows).toEqual([]);
      expect(result.monthTotals).toEqual([0, 0, 0]);
    });

    it('clamps the horizon to twelve months', async () => {
      subscriptionRepository.find.mockResolvedValue([]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });

      const result = await service.getChargeCalendar('workspace-1', 99);

      expect(result.months).toHaveLength(12);
    });

    it('totals each month across rows and sorts the biggest spender first', async () => {
      subscriptionRepository.find.mockResolvedValue([
        sub({ id: 'small', vendorName: 'GitHub', amount: 4 }),
        sub({ id: 'big', vendorName: 'WeWork', amount: 690 }),
      ]);
      workspaceRepository.findOne.mockResolvedValue({ currency: 'USD' });

      const result = await service.getChargeCalendar('workspace-1', 2);

      expect(result.rows.map(row => row.vendorName)).toEqual(['WeWork', 'GitHub']);
      result.monthTotals.forEach((total, index) => {
        expect(total).toBe(result.rows.reduce((sum, row) => sum + row.amounts[index], 0));
      });
    });
  });

  describe('audit trail', () => {
    const stored = () => ({
      id: 'subscription-1',
      workspaceId: 'workspace-1',
      vendorName: 'Netflix',
      amount: '15.99',
      frequency: SubscriptionFrequency.MONTHLY,
      currency: 'EUR',
      status: SubscriptionStatus.DETECTED,
      categoryId: null,
      nextChargeDate: '2026-10-01',
      vendorDomain: null,
      ownerId: null,
      reviewStatus: 'current',
      reviewAt: null,
      cancellationReason: null,
      realizedAnnualSavings: '0.00',
    });
    const expectEvent = (action: AuditAction, extra: Record<string, unknown> = {}) =>
      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'workspace-1',
          entityType: EntityType.SUBSCRIPTION,
          entityId: 'subscription-1',
          action,
          ...extra,
        }),
      );

    beforeEach(() => {
      subscriptionRepository.findOne.mockResolvedValue(stored());
      subscriptionRepository.create.mockImplementation(value => value);
      subscriptionRepository.save.mockImplementation(async value => value);
      decisionRepository.create.mockImplementation(value => value);
      decisionRepository.save.mockImplementation(async value => value);
    });

    it('records a created subscription', async () => {
      subscriptionRepository.save.mockImplementation(async value => ({ ...value, id: 'subscription-1' }));

      await service.create('workspace-1', 'user-1', {
        vendorName: 'Netflix',
        amount: 15.99,
        frequency: SubscriptionFrequency.MONTHLY,
      });

      expectEvent(AuditAction.CREATE, { actorId: 'user-1', meta: { name: 'Netflix' } });
    });

    it('refuses a category of another workspace, on create and on update', async () => {
      categoryRepository.findOne.mockResolvedValue(null);
      const theirs = { categoryId: '7d1f0a52-5b1e-4f5e-9d55-2f4f5d6c7b8a' };

      await expect(
        service.create('workspace-1', 'user-1', {
          vendorName: 'Netflix',
          amount: 15.99,
          frequency: SubscriptionFrequency.MONTHLY,
          ...theirs,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.update('subscription-1', 'workspace-1', 'user-1', theirs),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(categoryRepository.findOne).toHaveBeenCalledWith({
        where: { id: theirs.categoryId, workspaceId: 'workspace-1' },
      });
      expect(subscriptionRepository.save).not.toHaveBeenCalled();
    });

    it('records an update without flagging untouched decimals and dates as changed', async () => {
      await service.update('subscription-1', 'workspace-1', 'user-1', { amount: 17.99 });

      expectEvent(AuditAction.UPDATE, { actorId: 'user-1' });
      const { diff } = auditService.createEvent.mock.calls[0][0];
      const changed = Object.keys(diff.after).filter(
        key => JSON.stringify(diff.before[key]) !== JSON.stringify(diff.after[key]),
      );
      expect(changed).toEqual(['amount']);
    });

    it('settles a price change once the price is set by hand', async () => {
      const flagged = {
        ...stored(),
        riskStatus: 'price_changed',
        detectionMeta: { priceChange: { previous: 15.99, current: 17.99 }, source: 'detector' },
      };
      subscriptionRepository.findOne.mockResolvedValue(flagged);

      await service.update('subscription-1', 'workspace-1', 'user-1', { amount: 17.99 });

      expect(subscriptionRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ riskStatus: 'none', detectionMeta: { source: 'detector' } }),
      );
    });

    it('keeps a price change flagged when only the name is edited', async () => {
      subscriptionRepository.findOne.mockResolvedValue({ ...stored(), riskStatus: 'price_changed' });

      await service.update('subscription-1', 'workspace-1', 'user-1', { vendorName: 'Netflix Family' });

      expect(subscriptionRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ riskStatus: 'price_changed' }),
      );
    });

    it('records a removal', async () => {
      await service.remove('subscription-1', 'workspace-1', 'user-1');

      expect(subscriptionRepository.remove).toHaveBeenCalled();
      expectEvent(AuditAction.DELETE, { actorId: 'user-1' });
    });

    it('records a confirmed detection as a status change', async () => {
      await service.confirm('subscription-1', 'workspace-1', 'user-1');

      expectEvent(AuditAction.UPDATE, {
        actorId: 'user-1',
        diff: {
          before: expect.objectContaining({ status: SubscriptionStatus.DETECTED }),
          after: expect.objectContaining({ status: SubscriptionStatus.ACTIVE }),
        },
        meta: expect.objectContaining({ change: 'confirmed' }),
      });
    });

    it('records a dismissed detection as a deletion', async () => {
      await service.dismiss('subscription-1', 'workspace-1', 'user-1');

      expectEvent(AuditAction.DELETE, {
        actorId: 'user-1',
        meta: expect.objectContaining({ change: 'dismissed' }),
      });
    });

    it('records a decision with what was decided', async () => {
      await service.recordDecision('subscription-1', 'workspace-1', 'user-1', {
        decision: 'cancelled',
        note: 'Too expensive',
        realizedAnnualSavings: 191.88,
      } as any);

      expectEvent(AuditAction.UPDATE, {
        actorId: 'user-1',
        meta: expect.objectContaining({
          decision: expect.objectContaining({ type: 'cancelled', realizedAnnualSavings: 191.88 }),
        }),
      });
    });

    it('records an owner change with the previous and new owner', async () => {
      workspaceMemberRepository.findOne.mockResolvedValue({ userId: 'owner-1' });

      await service.assignOwner('subscription-1', 'workspace-1', 'owner-1', 'user-1');

      expectEvent(AuditAction.UPDATE, {
        actorId: 'user-1',
        diff: { before: { ownerId: null }, after: { ownerId: 'owner-1' } },
      });
    });

    it('does not fail the change when the audit write fails', async () => {
      auditService.createEvent.mockRejectedValue(new Error('audit down'));

      await expect(service.remove('subscription-1', 'workspace-1', 'user-1')).resolves.toBeUndefined();
      expect(subscriptionRepository.remove).toHaveBeenCalled();
    });
  });

  describe('checkUpcomingCharges', () => {
    const soon = (days: number) => {
      const date = new Date();
      date.setDate(date.getDate() + days);
      return date.toISOString().slice(0, 10);
    };

    it('keeps one running notification per workspace, keyed by the charges it lists', async () => {
      subscriptionRepository.find.mockResolvedValue([
        {
          id: 'sub-adobe',
          workspaceId: 'ws-1',
          vendorName: 'Adobe Creative Cloud',
          amount: '66.45',
          currency: 'EUR',
          nextChargeDate: soon(2),
        },
        {
          id: 'sub-dropbox',
          workspaceId: 'ws-1',
          vendorName: 'Dropbox',
          amount: '11.99',
          currency: 'EUR',
          nextChargeDate: soon(1),
        },
      ]);

      await service.checkUpcomingCharges();

      expect(notificationsService.createForWorkspaceMembers).toHaveBeenCalledTimes(1);
      const payload = notificationsService.createForWorkspaceMembers.mock.calls[0][0];
      expect(payload.messageKey).toBe('subscription.upcoming');
      expect(payload.messageParams.charges.items).toEqual([
        // Each with its day: "due soon" alone does not say when.
        { name: 'Adobe Creative Cloud', amount: 66.45, currency: 'EUR', date: soon(2) },
        { name: 'Dropbox', amount: 11.99, currency: 'EUR', date: soon(1) },
      ]);
      expect(payload.fingerprint).toBe(
        `sub-adobe:66.45:EUR:${soon(2)}|sub-dropbox:11.99:EUR:${soon(1)}`,
      );
    });

    it('uses the singular wording for a single charge', async () => {
      subscriptionRepository.find.mockResolvedValue([
        {
          id: 'sub-dropbox',
          workspaceId: 'ws-1',
          vendorName: 'Dropbox',
          amount: '11.99',
          currency: 'EUR',
          nextChargeDate: soon(1),
        },
      ]);

      await service.checkUpcomingCharges();

      expect(notificationsService.createForWorkspaceMembers.mock.calls[0][0].messageKey).toBe(
        'subscription.upcoming.one',
      );
    });

    describe('west of UTC', () => {
      afterEach(() => vi.useRealTimers());

      it('reminds of a charge due on the workspace\'s own day, which is still yesterday in UTC', async () => {
        // 02:00 UTC on the 9th is 21:00 on the 8th in New York.
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-09T02:00:00Z') });
        resetWorkspaceZoneCache();
        subscriptionRepository.manager = {
          getRepository: () => ({
            findOne: async () => ({ id: 'ws-1', settings: { timeZone: 'America/New_York' } }),
          }),
        };
        subscriptionRepository.find.mockResolvedValue([
          {
            id: 'sub-dropbox',
            workspaceId: 'ws-1',
            vendorName: 'Dropbox',
            amount: '11.99',
            currency: 'EUR',
            nextChargeDate: '2026-12-08',
          },
        ]);

        await service.checkUpcomingCharges();

        expect(notificationsService.createForWorkspaceMembers).toHaveBeenCalledTimes(1);
      });
    });
  });
  describe('paid from a budget', () => {
    const workspaceId = 'workspace-1';
    const budgetId = '3b0c6a1e-8f2d-4c55-9a7e-1d2e3f4a5b6c';
    const budget = { id: budgetId, name: 'Fun money', categoryId: 'category-fun' };
    const notAssessed = {
      taxRateId: null,
      taxRuleId: null,
      taxSource: null,
      taxAmount: null,
      taxNetAmount: null,
      taxReverseCharge: false,
      taxNotionalAmount: null,
    };
    const subscription = (over: Record<string, unknown> = {}) => ({
      id: 'sub-1',
      workspaceId,
      vendorName: 'ACME Music',
      amount: '9.99',
      currency: 'EUR',
      frequency: SubscriptionFrequency.MONTHLY,
      status: SubscriptionStatus.ACTIVE,
      categoryId: null,
      budgetId,
      nextChargeDate: '2026-10-05',
      lastChargeDate: '2026-09-05',
      riskStatus: 'none',
      detectionMeta: null,
      ...over,
    });
    const bankRow = (over: Record<string, unknown> = {}) => ({
      id: 'tx-1',
      workspaceId,
      payeeId: null,
      amount: '-9.99',
      currency: 'EUR',
      transactionDate: '2026-10-05',
      categoryId: 'category-misc',
      categorySource: TransactionCategorySource.KEYWORD,
      categoryReason: 'music',
      taxLocked: false,
      ...over,
    });
    const categorised = {
      categoryId: budget.categoryId,
      categorySource: TransactionCategorySource.RULE,
      categoryReason: budget.name,
      ...notAssessed,
    };

    beforeEach(() => {
      subscriptionRepository.create.mockImplementation(value => value);
      subscriptionRepository.save.mockImplementation(async value => ({ id: 'sub-1', ...value }));
      chargeRepository.create.mockImplementation(value => value);
      chargeRepository.save.mockImplementation(async value => ({
        id: 'charge-1',
        createdAt: new Date('2026-10-08T10:00:00.000Z'),
        ...value,
      }));
      chargeRepository.findOne.mockResolvedValue(null);
      budgetRepository.findOne.mockResolvedValue(budget);
      taxAssignmentService.resolve.mockResolvedValue(notAssessed);
    });

    it('links a budget of the workspace on create and records it', async () => {
      await service.create(workspaceId, 'user-1', {
        vendorName: 'ACME Music',
        amount: 9.99,
        frequency: SubscriptionFrequency.MONTHLY,
        budgetId,
      });

      expect(budgetRepository.findOne).toHaveBeenCalledWith({ where: { id: budgetId, workspaceId } });
      expect(subscriptionRepository.save).toHaveBeenCalledWith(expect.objectContaining({ budgetId }));
      const { diff } = auditService.createEvent.mock.calls[0][0];
      expect(diff.after.budgetId).toBe(budgetId);
    });

    it('refuses a budget of another workspace, on create and on update', async () => {
      budgetRepository.findOne.mockResolvedValue(null);
      subscriptionRepository.findOne.mockResolvedValue(subscription({ budgetId: null }));

      await expect(
        service.create(workspaceId, 'user-1', {
          vendorName: 'ACME Music',
          amount: 9.99,
          frequency: SubscriptionFrequency.MONTHLY,
          budgetId,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.update('sub-1', workspaceId, 'user-1', { budgetId }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(budgetRepository.findOne).toHaveBeenCalledWith({ where: { id: budgetId, workspaceId } });
      expect(subscriptionRepository.save).not.toHaveBeenCalled();
    });

    it('unlinks the budget with null and leaves it alone when left out', async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription());

      await service.update('sub-1', workspaceId, 'user-1', { vendorName: 'ACME Music Plus' });
      expect(subscriptionRepository.save).toHaveBeenLastCalledWith(
        expect.objectContaining({ budgetId }),
      );

      await service.update('sub-1', workspaceId, 'user-1', { budgetId: null });
      expect(budgetRepository.findOne).not.toHaveBeenCalled();
      expect(subscriptionRepository.save).toHaveBeenLastCalledWith(
        expect.objectContaining({ budgetId: null }),
      );
      const { diff } = auditService.createEvent.mock.calls[1][0];
      expect(diff).toEqual(
        expect.objectContaining({
          before: expect.objectContaining({ budgetId }),
          after: expect.objectContaining({ budgetId: null }),
        }),
      );
      // Unlinking moves no row: only new payments are categorised.
      expect(transactionManager.update).not.toHaveBeenCalled();
    });

    it("a bank row recorded as a payment takes the budget's category", async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription());
      transactionRepository.findOne.mockResolvedValue(bankRow());

      await service.recordCharge('sub-1', workspaceId, 'user-1', { transactionId: 'tx-1' });

      expect(budgetRepository.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: budgetId, workspaceId } }),
      );
      expect(transactionManager.update).toHaveBeenCalledWith(
        Transaction,
        { id: 'tx-1', workspaceId },
        categorised,
      );
      // The tax follows the new category, read in the same transaction.
      expect(taxAssignmentService.resolve).toHaveBeenCalledWith(
        expect.objectContaining({ categoryId: budget.categoryId }),
        transactionManager,
      );
    });

    it('linking a payment to its bank row categorises the row too', async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription());
      chargeRepository.findOne
        .mockResolvedValueOnce({
          id: 'charge-1',
          subscriptionId: 'sub-1',
          workspaceId,
          transactionId: null,
          amount: '9.99',
          currency: 'EUR',
          chargeDate: '2026-10-05',
          expectedAmount: '9.99',
          expectedDate: '2026-10-05',
          matchStatus: 'matched',
          createdAt: new Date('2026-10-08T10:00:00.000Z'),
        })
        .mockResolvedValueOnce(null);
      chargeRepository.save.mockImplementation(async value => value);
      transactionRepository.findOne.mockResolvedValue(bankRow());

      await service.linkCharge('sub-1', 'charge-1', workspaceId, 'user-1', { transactionId: 'tx-1' });

      expect(transactionManager.update).toHaveBeenCalledWith(
        Transaction,
        { id: 'tx-1', workspaceId },
        categorised,
      );
    });

    it('keeps a category a person picked, and a row on a filed return', async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription());
      transactionRepository.findOne.mockResolvedValueOnce(
        bankRow({ categorySource: TransactionCategorySource.MANUAL }),
      );
      await service.recordCharge('sub-1', workspaceId, 'user-1', { transactionId: 'tx-1' });

      transactionRepository.findOne.mockResolvedValueOnce(bankRow({ id: 'tx-2', taxLocked: true }));
      await service.recordCharge('sub-1', workspaceId, 'user-1', { transactionId: 'tx-2' });

      expect(chargeRepository.save).toHaveBeenCalledTimes(2);
      expect(transactionManager.update).not.toHaveBeenCalled();
    });

    it('a payment typed in by hand has no row to categorise', async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription());

      await service.recordCharge('sub-1', workspaceId, 'user-1', { chargeDate: '2026-10-05' });

      expect(chargeRepository.save).toHaveBeenCalled();
      expect(budgetRepository.findOne).not.toHaveBeenCalled();
      expect(transactionManager.update).not.toHaveBeenCalled();
    });

    it('a subscription without a budget leaves the row as it is', async () => {
      subscriptionRepository.findOne.mockResolvedValue(subscription({ budgetId: null }));
      transactionRepository.findOne.mockResolvedValue(bankRow());

      await service.recordCharge('sub-1', workspaceId, 'user-1', { transactionId: 'tx-1' });

      expect(budgetRepository.findOne).not.toHaveBeenCalled();
      expect(transactionManager.update).not.toHaveBeenCalled();
    });

    it("an auto-linked row takes the budget's category in the caller's transaction", async () => {
      transactionManager.query.mockResolvedValue([{ subscription_id: 'sub-1' }]);
      subscriptionRepository.findOne.mockResolvedValue(subscription());
      const row = bankRow({ id: 'tx-new', payeeId: 'payee-acme' }) as unknown as Transaction;

      const audit = await service.autoLinkTransaction(transactionManager as any, row);

      expect(audit).not.toBeNull();
      expect(transactionManager.update).toHaveBeenCalledWith(
        Transaction,
        { id: 'tx-new', workspaceId },
        categorised,
      );
      // The importer's copy of the row says what is stored.
      expect(row).toEqual(expect.objectContaining({ categoryId: budget.categoryId }));
    });
  });
});
