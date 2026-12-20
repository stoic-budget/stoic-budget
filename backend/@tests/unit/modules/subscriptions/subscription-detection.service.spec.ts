import { countedSql } from '@/common/utils/counted-transactions.util';
import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationType } from '../../../../src/entities/notification.entity';
import {
  Subscription,
  SubscriptionFrequency,
  SubscriptionRiskStatus,
  SubscriptionStatus,
} from '../../../../src/entities/subscription.entity';
import { Transaction } from '../../../../src/entities/transaction.entity';
import { Workspace } from '../../../../src/entities/workspace.entity';
import { NotificationsService } from '../../../../src/modules/notifications/notifications.service';
import { SubscriptionDetectionService } from '../../../../src/modules/subscriptions/subscription-detection.service';
import { rememberDismissedVendors } from '../../../../src/modules/subscriptions/subscription-dismissals';

const charge = (date: string, amount: number) => ({
  id: `tx-${date}`,
  counterpartyName: 'Spotify',
  vendorNormalized: 'Spotify',
  amount,
  transactionDate: date,
  categoryId: null,
  currency: 'USD',
});

describe('SubscriptionDetectionService price changes', () => {
  let service: SubscriptionDetectionService;
  let transactions: ReturnType<typeof queryBuilderMock>;
  const subscriptionRepository = { findOne: vi.fn(), create: vi.fn(), save: vi.fn() };
  const workspaceRepository = { findOne: vi.fn(), update: vi.fn(), query: vi.fn() };
  const notificationsService = { createForWorkspaceMembers: vi.fn() };

  function queryBuilderMock(rows: unknown[], waiting: string[] = []) {
    const qb = {
      select: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue(rows),
      // Vendors with rows still waiting in Review.
      getRawMany: vi.fn().mockResolvedValue(waiting.map(vendor => ({ vendor }))),
    };
    return { createQueryBuilder: vi.fn(() => qb) };
  }

  async function build(rows: unknown[], waiting: string[] = []) {
    transactions = queryBuilderMock(rows, waiting);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SubscriptionDetectionService,
        { provide: getRepositoryToken(Transaction), useValue: transactions },
        { provide: getRepositoryToken(Subscription), useValue: subscriptionRepository },
        { provide: getRepositoryToken(Workspace), useValue: workspaceRepository },
        { provide: NotificationsService, useValue: notificationsService },
      ],
    }).compile();
    service = module.get(SubscriptionDetectionService);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    subscriptionRepository.save.mockImplementation(async (row: Subscription) => row);
  });

  // Three of twelve monthly charges confirmed read as quarterly (#663).
  it('waits for the charges still in Review before judging a vendor', async () => {
    await build(
      [charge('2026-01-05', 10), charge('2026-04-05', 10), charge('2026-07-05', 10)],
      ['SPOTIFY '],
    );
    subscriptionRepository.findOne.mockResolvedValue(null);
    subscriptionRepository.create.mockImplementation((row: unknown) => row);
    workspaceRepository.findOne.mockResolvedValue({ settings: null });

    await expect(service.runDetection('ws-1')).resolves.toEqual([]);
    expect(subscriptionRepository.save).not.toHaveBeenCalled();
  });

  it('lets only rows that came in during the last 30 days hold a vendor back', async () => {
    await build([charge('2026-01-05', 10), charge('2026-02-05', 10), charge('2026-03-05', 10)]);
    subscriptionRepository.findOne.mockResolvedValue(null);
    subscriptionRepository.create.mockImplementation((row: unknown) => row);
    workspaceRepository.findOne.mockResolvedValue({ settings: null });
    const before = Date.now();

    await service.runDetection('ws-1');

    // A row forgotten in Review for months must not stop detection for good.
    const qb = transactions.createQueryBuilder();
    const recent = qb.andWhere.mock.calls.find(([sql]: [string]) => sql.includes('created_at'));
    expect(recent?.[0]).toBe('t.created_at >= :recent');
    const days = (before - recent?.[1].recent.getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(30);
  });

  it('does not suggest a vendor the workspace dismissed', async () => {
    await build([charge('2026-01-05', 10), charge('2026-02-05', 10), charge('2026-03-05', 10)]);
    subscriptionRepository.findOne.mockResolvedValue(null);
    subscriptionRepository.create.mockImplementation((row: unknown) => row);
    workspaceRepository.findOne.mockResolvedValue({ settings: null });

    await expect(service.runDetection('ws-1')).resolves.toHaveLength(1);

    await rememberDismissedVendors(workspaceRepository as never, 'ws-1', {
      vendorName: 'Spotify',
      vendorRaw: 'SPOTIFY P12345',
    });
    const [, [, names]] = workspaceRepository.query.mock.calls[0];
    workspaceRepository.findOne.mockResolvedValue({
      settings: { dismissedSubscriptionVendors: JSON.parse(names) },
    });
    subscriptionRepository.create.mockClear();

    await expect(service.runDetection('ws-1')).resolves.toEqual([]);
    expect(subscriptionRepository.create).not.toHaveBeenCalled();
  });

  it('still keeps a row the workspace has for a dismissed vendor up to date', async () => {
    const existing = {
      id: 'sub-1',
      vendorName: 'Spotify',
      amount: 10,
      frequency: SubscriptionFrequency.MONTHLY,
      status: SubscriptionStatus.ACTIVE,
      detectionMeta: {},
    } as unknown as Subscription;
    await build([charge('2026-01-05', 10), charge('2026-02-05', 10)]);
    subscriptionRepository.findOne.mockResolvedValue(existing);
    workspaceRepository.findOne.mockResolvedValue({
      settings: { dismissedSubscriptionVendors: ['spotify'] },
    });
    await service.runDetection('ws-1');
    expect(subscriptionRepository.save).toHaveBeenCalledWith(existing);
  });

  it('flags a settled new price, stores the yearly effect and tells the workspace', async () => {
    const existing = {
      id: 'sub-1',
      vendorName: 'Spotify',
      currency: 'USD',
      amount: 10,
      frequency: SubscriptionFrequency.MONTHLY,
      status: SubscriptionStatus.ACTIVE,
      riskStatus: SubscriptionRiskStatus.NONE,
      detectionMeta: {},
    } as unknown as Subscription;
    subscriptionRepository.findOne.mockResolvedValue(existing);
    await build([
      charge('2026-05-01', 10),
      charge('2026-06-01', 10),
      charge('2026-07-01', 11),
      charge('2026-08-01', 11),
    ]);

    await service.runDetection('ws-1');

    expect(existing.amount).toBe(11);
    expect(existing.riskStatus).toBe(SubscriptionRiskStatus.PRICE_CHANGED);
    expect(existing.detectionMeta.priceChange).toMatchObject({
      previous: 10,
      current: 11,
      delta: 1,
      yearlyDelta: 12,
    });
    expect(notificationsService.createForWorkspaceMembers).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'ws-1',
        type: NotificationType.SUBSCRIPTION_PRICE_CHANGED,
        messageKey: 'subscription.price_changed',
        messageParams: expect.objectContaining({ vendor: 'Spotify', delta: '+1.00', yearly: '+12.00' }),
        entityId: 'sub-1',
      }),
    );
  });

  it.each([
    ['every charge', ['ILS', 'ILS', 'ILS', 'ILS']],
    ['the latest two charges', ['USD', 'USD', 'ILS', 'ILS']],
  ])('never reads a price change off another currency: %s', async (_label, currencies) => {
    const existing = {
      id: 'sub-1',
      vendorName: 'Spotify',
      currency: 'USD',
      amount: 10,
      frequency: SubscriptionFrequency.MONTHLY,
      status: SubscriptionStatus.ACTIVE,
      detectionMeta: {},
    } as unknown as Subscription;
    subscriptionRepository.findOne.mockResolvedValue(existing);
    workspaceRepository.findOne.mockResolvedValue({ settings: null });
    const dates = ['2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01'];
    await build(
      dates.map((date, i) => ({ ...charge(date, i < 2 ? 10 : 11), currency: currencies[i] })),
    );

    await service.runDetection('ws-1');

    expect(existing.amount).toBe(10);
    expect(notificationsService.createForWorkspaceMembers).not.toHaveBeenCalled();
  });

  it('still reads a new price off charges that carry no currency', async () => {
    const existing = {
      id: 'sub-1',
      vendorName: 'Spotify',
      currency: 'USD',
      amount: 10,
      frequency: SubscriptionFrequency.MONTHLY,
      status: SubscriptionStatus.ACTIVE,
      detectionMeta: {},
    } as unknown as Subscription;
    subscriptionRepository.findOne.mockResolvedValue(existing);
    workspaceRepository.findOne.mockResolvedValue({ settings: null });
    const dates = ['2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01'];
    await build(dates.map((date, i) => ({ ...charge(date, i < 2 ? 10 : 11), currency: null })));

    await service.runDetection('ws-1');

    expect(existing.amount).toBe(11);
  });

  it('reads a new price of a plan whose currency is stored in lower case', async () => {
    const existing = {
      id: 'sub-1',
      vendorName: 'Spotify',
      currency: 'usd',
      amount: 10,
      frequency: SubscriptionFrequency.MONTHLY,
      status: SubscriptionStatus.ACTIVE,
      detectionMeta: {},
    } as unknown as Subscription;
    subscriptionRepository.findOne.mockResolvedValue(existing);
    workspaceRepository.findOne.mockResolvedValue({ settings: null });
    const dates = ['2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01'];
    await build(dates.map((date, i) => charge(date, i < 2 ? 10 : 11)));

    await service.runDetection('ws-1');

    expect(existing.amount).toBe(11);
  });

  it('detects subscriptions from confirmed charges only', async () => {
    await build([]);

    await service.runDetection('ws-1');

    const qb = transactions.createQueryBuilder.mock.results[0].value;
    expect(qb.andWhere).toHaveBeenCalledWith(countedSql('t'));
  });

  it('never reads a charge left out of budgets as a repeating one', async () => {
    await build([]);

    await service.runDetection('ws-1');

    const qb = transactions.createQueryBuilder.mock.results[0].value;
    expect(qb.andWhere).toHaveBeenCalledWith('t.excluded_from_budgets = false');
  });

  it('stays quiet while only the latest charge differs, and never repeats a known change', async () => {
    const existing = {
      id: 'sub-1',
      vendorName: 'Spotify',
      currency: 'USD',
      amount: 10,
      frequency: SubscriptionFrequency.MONTHLY,
      status: SubscriptionStatus.ACTIVE,
      riskStatus: SubscriptionRiskStatus.NONE,
      detectionMeta: {},
    } as unknown as Subscription;
    subscriptionRepository.findOne.mockResolvedValue(existing);
    await build([charge('2026-06-01', 10), charge('2026-07-01', 10), charge('2026-08-01', 11)]);

    await service.runDetection('ws-1');
    expect(existing.amount).toBe(10);
    expect(notificationsService.createForWorkspaceMembers).not.toHaveBeenCalled();

    existing.amount = 11;
    existing.detectionMeta = { priceChange: { previous: 10, current: 11 } };
    await build([charge('2026-07-01', 11), charge('2026-08-01', 11)]);
    await service.runDetection('ws-1');
    expect(notificationsService.createForWorkspaceMembers).not.toHaveBeenCalled();
    expect(existing.detectionMeta.priceChange).toMatchObject({ previous: 10, current: 11 });
  });

  it('reads a charge with no currency as the workspace currency, not the installation default', async () => {
    const saved = process.env.DEFAULT_CURRENCY;
    process.env.DEFAULT_CURRENCY = 'JPY';
    try {
      const rows = ['2026-01-05', '2026-02-05', '2026-03-05'].map(d => ({
        ...charge(d, 10),
        currency: null,
      }));
      await build(rows);
      subscriptionRepository.findOne.mockResolvedValue(null);
      subscriptionRepository.create.mockImplementation((row: unknown) => row);
      workspaceRepository.findOne.mockResolvedValue({ settings: null, currency: 'KZT' });

      const [created] = await service.runDetection('ws-1');

      expect(created.currency).toBe('KZT');
    } finally {
      if (saved === undefined) delete process.env.DEFAULT_CURRENCY;
      else process.env.DEFAULT_CURRENCY = saved;
    }
  });

  describe('at a weekly or fortnightly rhythm', () => {
    const detect = async (rows: ReturnType<typeof charge>[]) => {
      await build(rows);
      subscriptionRepository.findOne.mockResolvedValue(null);
      subscriptionRepository.create.mockImplementation((row: unknown) => row);
      workspaceRepository.findOne.mockResolvedValue({ settings: null });
      return service.runDetection('ws-1');
    };

    it('does not offer two purchases at a shop a week apart', async () => {
      await expect(detect([charge('2026-11-05', 150), charge('2026-11-12', 158)])).resolves.toEqual(
        [],
      );
    });

    it('does not offer a habit whose price keeps changing', async () => {
      const rows = [
        charge('2026-11-01', 19.9),
        charge('2026-11-15', 16.4),
        charge('2026-11-29', 19.9),
        charge('2026-12-13', 16.4),
      ];
      await expect(detect(rows)).resolves.toEqual([]);
    });

    it('still offers three charges at one weekly price', async () => {
      const rows = [charge('2026-11-05', 9.99), charge('2026-11-12', 9.99), charge('2026-11-19', 9.99)];
      const found = await detect(rows);
      expect(found).toHaveLength(1);
      expect(found[0].frequency).toBe(SubscriptionFrequency.WEEKLY);
    });

    it('still offers two monthly charges', async () => {
      const found = await detect([charge('2026-10-05', 10), charge('2026-11-05', 10)]);
      expect(found).toHaveLength(1);
    });

    it('keeps updating a known weekly plan whose price went up', async () => {
      const rows = [
        ...['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22', '2026-10-29', '2026-11-05'].map(
          date => charge(date, 9.99),
        ),
        charge('2026-11-12', 10.99),
        charge('2026-11-19', 10.99),
        charge('2026-11-26', 10.99),
      ];
      await build(rows);
      const known = {
        id: 'sub-1',
        status: SubscriptionStatus.ACTIVE,
        amount: 9.99,
        currency: 'USD',
        frequency: SubscriptionFrequency.WEEKLY,
        billingDay: null,
        detectionMeta: {},
      };
      subscriptionRepository.findOne.mockResolvedValue(known);
      workspaceRepository.findOne.mockResolvedValue({ settings: null });

      await service.runDetection('ws-1');

      expect(subscriptionRepository.save).toHaveBeenCalledWith(known);
      expect(known.amount).toBe(10.99);
    });
  });
});
