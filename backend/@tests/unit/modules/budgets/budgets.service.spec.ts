import { flowsSql } from '@/common/utils/counted-transactions.util';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { AuditAction, EntityType } from '@/entities/audit-event.entity';
import { BudgetPeriodType, BudgetRolloverMode } from '@/entities/budget.entity';
import { SubscriptionFrequency, SubscriptionStatus } from '@/entities/subscription.entity';
import { WorkspaceKind } from '@/entities/workspace.entity';
import { BudgetsService } from '@/modules/budgets/budgets.service';
import { In, IsNull, MoreThanOrEqual } from 'typeorm';
import { workspaceCurrencyStub } from '../../../helpers/workspace-currency-stub';

const createRepoMock = () => ({
  create: vi.fn((data: unknown) => data),
  save: vi.fn(async (data: unknown) => data),
  find: vi.fn(),
  findOne: vi.fn(),
  remove: vi.fn(),
  update: vi.fn(),
  createQueryBuilder: vi.fn(),
});

// The period's spending, summed per day and currency; no currency reads as the budget's own.
const createQueryBuilderMock = (total: string) => ({
  select: vi.fn().mockReturnThis(),
  addSelect: vi.fn().mockReturnThis(),
  where: vi.fn().mockReturnThis(),
  andWhere: vi.fn().mockReturnThis(),
  groupBy: vi.fn().mockReturnThis(),
  addGroupBy: vi.fn().mockReturnThis(),
  getRawMany: vi.fn().mockResolvedValue([{ date: '2026-05-01', currency: null, each: total, count: '1' }]),
});

describe('BudgetsService', () => {
  const budgetRepository = createRepoMock();
  const transactionRepository = createRepoMock();
  const goalRepository = createRepoMock();
  const categoryRepository = createRepoMock();
  const notificationsService = {
    createForWorkspaceMembers: vi.fn(),
  };
  const auditService = {
    createEvent: vi.fn(),
  };

  let service: BudgetsService;

  beforeEach(() => {
    vi.resetAllMocks();
    // resetAllMocks drops the pass-through implementations, and the service
    // now reads the saved entity back to record it in the audit trail.
    budgetRepository.create.mockImplementation((data: unknown) => data);
    budgetRepository.save.mockImplementation(async (data: unknown) => data);
    categoryRepository.findOne.mockResolvedValue({ id: 'category-1' });
    categoryRepository.find.mockResolvedValue([]);
    vi.useFakeTimers().setSystemTime(new Date('2026-05-08T12:00:00.000Z'));
    service = new BudgetsService(
      budgetRepository as any,
      transactionRepository as any,
      goalRepository as any,
      notificationsService as any,
      auditService as any,
      workspaceCurrencyStub() as never,
      categoryRepository as any,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns budgets with spending computed from transactions', async () => {
    budgetRepository.find.mockResolvedValue([
      {
        id: 'budget-1',
        workspaceId: 'workspace-1',
        categoryId: 'category-1',
        name: 'Cloud tools',
        limitAmount: 100,
        currency: 'USD',
        periodType: BudgetPeriodType.MONTHLY,
        currentPeriodStart: new Date('2026-05-01T00:00:00.000Z'),
      },
    ]);
    transactionRepository.createQueryBuilder.mockReturnValue(
      createQueryBuilderMock('30'),
    );

    const result = await service.findAll('workspace-1');

    expect(result[0]).toEqual(
      expect.objectContaining({
        limitAmount: 100,
        spentAmount: 30,
        percentUsed: 30,
        currency: 'USD',
        // The client counts the days left in the period from these.
        periodStart: '2026-05-01',
        periodEnd: '2026-05-31',
      }),
    );
  });

  it('measures the period of the day asked for, not today', async () => {
    budgetRepository.find.mockResolvedValue([
      {
        id: 'budget-1',
        workspaceId: 'workspace-1',
        categoryId: 'category-1',
        name: 'Cloud tools',
        limitAmount: 100,
        currency: 'USD',
        periodType: BudgetPeriodType.MONTHLY,
        currentPeriodStart: new Date('2026-05-01T00:00:00.000Z'),
      },
    ]);
    const query = createQueryBuilderMock('80');
    transactionRepository.createQueryBuilder.mockReturnValue(query);

    const [budget] = await service.findAll('workspace-1', new Date(2026, 2, 31));

    const start = query.andWhere.mock.calls.find(([sql]) => String(sql).includes(':start'));
    const end = query.andWhere.mock.calls.find(([sql]) => String(sql).includes(':end'));
    expect(start?.[1].start).toEqual(new Date(2026, 2, 1));
    expect(end?.[1].end.getMonth()).toBe(2);
    expect(budget).toEqual(
      expect.objectContaining({
        spentAmount: 80,
        percentUsed: 80,
        // The bounds are of the day asked for too, not of today (May).
        periodStart: '2026-03-01',
        periodEnd: '2026-03-31',
      }),
    );
  });

  it('gives the days left in the same pay period the spending is measured in', async () => {
    const payPeriods = { contextFor: vi.fn().mockResolvedValue({ monthStart: { kind: 'day', day: 25 } }) };
    const withPayPeriod = new BudgetsService(
      budgetRepository as any,
      transactionRepository as any,
      goalRepository as any,
      notificationsService as any,
      auditService as any,
      workspaceCurrencyStub() as never,
      categoryRepository as any,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      payPeriods as never,
    );
    budgetRepository.find.mockResolvedValue([
      {
        id: 'budget-1',
        workspaceId: 'workspace-1',
        categoryId: 'category-1',
        name: 'Groceries',
        limitAmount: 600,
        currency: 'USD',
        periodType: BudgetPeriodType.MONTHLY,
      },
    ]);
    const query = createQueryBuilderMock('20');
    transactionRepository.createQueryBuilder.mockReturnValue(query);

    const [budget] = await withPayPeriod.findAll('workspace-1', new Date(2026, 10, 27));

    const start = query.andWhere.mock.calls.find(([sql]) => String(sql).includes(':start'));
    expect(start?.[1].start).toEqual(new Date(2026, 10, 25));
    expect(budget).toEqual(
      expect.objectContaining({
        spentAmount: 20,
        periodStart: '2026-11-25',
        periodEnd: '2026-12-24',
      }),
    );
  });

  it('creates a budget with correct fields', async () => {
    budgetRepository.findOne.mockResolvedValue(null);

    await service.create('workspace-1', 'user-1', {
      name: 'Rent',
      categoryId: 'category-1',
      limitAmount: 10000,
      currency: 'KZT',
      periodType: BudgetPeriodType.MONTHLY,
    });

    expect(budgetRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Rent',
        categoryId: 'category-1',
        limitAmount: 10000,
        currency: 'KZT',
        periodType: BudgetPeriodType.MONTHLY,
      }),
    );
  });

  it('refuses a category of another workspace', async () => {
    budgetRepository.findOne.mockResolvedValue(null);
    categoryRepository.findOne.mockResolvedValue(null);

    await expect(
      service.create('workspace-1', 'user-1', {
        name: 'Theirs',
        categoryId: 'category-of-another-workspace',
        limitAmount: 10,
        periodType: BudgetPeriodType.MONTHLY,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(categoryRepository.findOne).toHaveBeenCalledWith({
      where: { id: 'category-of-another-workspace', workspaceId: 'workspace-1' },
    });
    expect(budgetRepository.save).not.toHaveBeenCalled();
  });

  it('accepts fields on update via Object.assign', async () => {
    const budget = {
      id: 'budget-1',
      workspaceId: 'workspace-1',
      categoryId: 'category-1',
      name: 'Rent',
      limitAmount: 10000,
      currency: 'KZT',
      periodType: BudgetPeriodType.MONTHLY,
      currentPeriodStart: new Date('2026-05-01T00:00:00.000Z'),
    };
    budgetRepository.findOne.mockResolvedValue(budget);

    await service.update('budget-1', 'workspace-1', 'user-1', {
      name: 'Rent updated',
      limitAmount: 12000,
    });

    expect(budgetRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Rent updated',
        limitAmount: 12000,
        categoryId: 'category-1',
        periodType: BudgetPeriodType.MONTHLY,
      }),
    );
  });

  it('attaches a budget to a goal of the same workspace', async () => {
    budgetRepository.findOne.mockResolvedValue(null);
    goalRepository.findOne.mockResolvedValue({ id: 'goal-1', workspaceId: 'workspace-1' });

    await service.create('workspace-1', 'user-1', {
      name: 'Renovation supplies',
      categoryId: 'category-1',
      limitAmount: 50000,
      periodType: BudgetPeriodType.MONTHLY,
      goalId: 'goal-1',
    });

    expect(goalRepository.findOne).toHaveBeenCalledWith({
      where: { id: 'goal-1', workspaceId: 'workspace-1' },
    });
    expect(budgetRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ goalId: 'goal-1' }),
    );
  });

  it('leaves goalId null when no goal is given', async () => {
    budgetRepository.findOne.mockResolvedValue(null);

    await service.create('workspace-1', 'user-1', {
      name: 'Rent',
      categoryId: 'category-1',
      limitAmount: 10000,
      periodType: BudgetPeriodType.MONTHLY,
    });

    expect(goalRepository.findOne).not.toHaveBeenCalled();
    expect(budgetRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ goalId: null }),
    );
  });

  it('looks for a duplicate only among unattached budgets when no goal is given', async () => {
    // A bare null in a find `where` is dropped, so a goal's budget on the same
    // category used to block the household one with a 409.
    budgetRepository.findOne.mockResolvedValue(null);

    await service.create('workspace-1', 'user-1', {
      name: 'Rent',
      categoryId: 'category-1',
      limitAmount: 10000,
      periodType: BudgetPeriodType.MONTHLY,
    });

    expect(budgetRepository.findOne).toHaveBeenCalledWith({
      where: {
        workspaceId: 'workspace-1',
        categoryId: 'category-1',
        periodType: BudgetPeriodType.MONTHLY,
        goalId: IsNull(),
      },
    });
  });

  it('refuses a goal that belongs to another workspace', async () => {
    budgetRepository.findOne.mockResolvedValue(null);
    goalRepository.findOne.mockResolvedValue(null);

    await expect(
      service.create('workspace-1', 'user-1', {
        name: 'Rent',
        categoryId: 'category-1',
        limitAmount: 10000,
        periodType: BudgetPeriodType.MONTHLY,
        goalId: 'goal-of-another-tenant',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(budgetRepository.save).not.toHaveBeenCalled();
  });

  it('checks the goal on update before assigning the payload', async () => {
    budgetRepository.findOne.mockResolvedValue({
      id: 'budget-1',
      workspaceId: 'workspace-1',
      categoryId: 'category-1',
      goalId: null,
    });
    goalRepository.findOne.mockResolvedValue(null);

    await expect(
      service.update('budget-1', 'workspace-1', 'user-1', { goalId: 'goal-of-another-tenant' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(budgetRepository.save).not.toHaveBeenCalled();
  });

  it('detaches a budget from its goal when goalId is explicitly null', async () => {
    budgetRepository.findOne.mockResolvedValue({
      id: 'budget-1',
      workspaceId: 'workspace-1',
      categoryId: 'category-1',
      goalId: 'goal-1',
    });

    await service.update('budget-1', 'workspace-1', 'user-1', { goalId: null });

    expect(goalRepository.findOne).not.toHaveBeenCalled();
    expect(budgetRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ goalId: null }),
    );
  });

  describe('project budgets', () => {
    it('allows a second budget on a category when it serves a goal', async () => {
      // No unattached budget matches, because the create looks for one scoped
      // to the same goal — the household limit on this category is a different
      // row and must not block the project one.
      budgetRepository.findOne.mockResolvedValue(null);
      goalRepository.findOne.mockResolvedValue({ id: 'goal-1', workspaceId: 'workspace-1' });

      await service.create('workspace-1', 'user-1', {
        name: 'Transport for the move',
        categoryId: 'category-1',
        limitAmount: 200000,
        periodType: BudgetPeriodType.MONTHLY,
        goalId: 'goal-1',
      });

      expect(budgetRepository.findOne).toHaveBeenCalledWith({
        where: {
          workspaceId: 'workspace-1',
          categoryId: 'category-1',
          periodType: BudgetPeriodType.MONTHLY,
          goalId: 'goal-1',
        },
      });
      expect(budgetRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ goalId: 'goal-1' }),
      );
    });

    it('still rejects a duplicate within the same goal', async () => {
      budgetRepository.findOne.mockResolvedValue({ id: 'existing' });

      await expect(
        service.create('workspace-1', 'user-1', {
          name: 'Transport for the move',
          categoryId: 'category-1',
          limitAmount: 200000,
          periodType: BudgetPeriodType.MONTHLY,
          goalId: 'goal-1',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('stores the window it was given', async () => {
      budgetRepository.findOne.mockResolvedValue(null);

      await service.create('workspace-1', 'user-1', {
        name: 'Moving costs',
        categoryId: 'category-1',
        limitAmount: 300000,
        periodType: BudgetPeriodType.MONTHLY,
        startsOn: '2026-02-01',
        endsOn: '2026-08-31',
      });

      expect(budgetRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ startsOn: '2026-02-01', endsOn: '2026-08-31' }),
      );
    });

    it('refuses a window that ends before it starts', async () => {
      budgetRepository.findOne.mockResolvedValue(null);

      await expect(
        service.create('workspace-1', 'user-1', {
          name: 'Moving costs',
          categoryId: 'category-1',
          limitAmount: 300000,
          periodType: BudgetPeriodType.MONTHLY,
          startsOn: '2026-08-01',
          endsOn: '2026-02-28',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('counts only the part of the month the budget governs', async () => {
      budgetRepository.find.mockResolvedValue([
        {
          id: 'budget-1',
          workspaceId: 'workspace-1',
          categoryId: 'category-1',
          name: 'Moving costs',
          limitAmount: 300000,
          currency: 'KZT',
          periodType: BudgetPeriodType.MONTHLY,
          currentPeriodStart: new Date('2026-05-01T00:00:00.000Z'),
          startsOn: '2026-05-05',
          endsOn: null,
        },
      ]);
      const builder = createQueryBuilderMock('50000');
      transactionRepository.createQueryBuilder.mockReturnValue(builder);

      const [budget] = await service.findAll('workspace-1');

      expect(budget.isActive).toBe(true);
      // The 1st to the 4th is outside the window and never reaches the query.
      expect(builder.andWhere).toHaveBeenCalledWith('t.transaction_date >= :start', {
        start: new Date(2026, 4, 5),
      });
    });

    it('reports no spending once the window has closed', async () => {
      budgetRepository.find.mockResolvedValue([
        {
          id: 'budget-1',
          workspaceId: 'workspace-1',
          categoryId: 'category-1',
          name: 'Moving costs',
          limitAmount: 300000,
          currency: 'KZT',
          periodType: BudgetPeriodType.MONTHLY,
          currentPeriodStart: new Date('2026-05-01T00:00:00.000Z'),
          startsOn: '2026-01-01',
          endsOn: '2026-03-31',
        },
      ]);

      const [budget] = await service.findAll('workspace-1');

      expect(budget.spentAmount).toBe(0);
      expect(budget.percentUsed).toBe(0);
      expect(budget.isActive).toBe(false);
      expect(budget.periodEnd).toBeNull();
      expect(transactionRepository.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('stops alerting on a budget whose window has closed', async () => {
      budgetRepository.find.mockResolvedValue([
        {
          id: 'budget-1',
          workspaceId: 'workspace-1',
          categoryId: 'category-1',
          name: 'Moving costs',
          limitAmount: 100,
          currency: 'KZT',
          periodType: BudgetPeriodType.MONTHLY,
          currentPeriodStart: new Date('2026-05-01T00:00:00.000Z'),
          startsOn: '2026-01-01',
          endsOn: '2026-03-31',
          alertAt80Sent: false,
          alertAt100Sent: false,
        },
      ]);

      await service.checkBudgetAlerts('workspace-1');

      expect(notificationsService.createForWorkspaceMembers).not.toHaveBeenCalled();
    });
  });

  // A statement for last month approved this month: that month's overspend is
  // told once, on its own, and this month's alerts are left as they are (#663).
  describe('alerts for a past period', () => {
    /** Notifications already sent about the budget, as the lookup reads them. */
    let sent: Array<{ meta: Record<string, unknown> | null; created_at: Date }>;
    let claims: Set<string>;
    const manager = { query: vi.fn(), transaction: vi.fn() };
    const budget = (extra: Record<string, unknown> = {}) => ({
      id: 'budget-1',
      workspaceId: 'workspace-1',
      categoryId: 'category-1',
      name: 'Groceries',
      limitAmount: 100,
      currency: 'USD',
      periodType: BudgetPeriodType.MONTHLY,
      currentPeriodStart: new Date('2026-05-01T00:00:00.000Z'),
      createdAt: new Date('2026-01-10T00:00:00.000Z'),
      alertAt80Sent: false,
      alertAt100Sent: false,
      ...extra,
    });
    const april = new Date(2026, 3, 20);
    const pastNotices = () =>
      notificationsService.createForWorkspaceMembers.mock.calls
        .map(([payload]) => payload)
        .filter(payload => Array.isArray(payload.meta?.periodStarts));

    beforeEach(() => {
      sent = [];
      (budgetRepository as any).manager = manager;
      manager.query.mockReset();
      manager.transaction.mockReset();
      claims = new Set();
      // The claim table: a period inserted twice is returned once.
      manager.query.mockImplementation(async (sql: string, params: unknown[]) => {
        if (!sql.includes('INSERT INTO budget_period_alerts')) return sent;
        await new Promise(resolve => setTimeout(resolve, 1));
        const won = (params[1] as string[]).filter(start => !claims.has(`${params[0]}:${start}`));
        for (const start of won) claims.add(`${params[0]}:${start}`);
        return won.map(period_start => ({ period_start }));
      });
      // A notice is a row the next lookup finds.
      notificationsService.createForWorkspaceMembers.mockImplementation(async payload => {
        await new Promise(resolve => setTimeout(resolve, 5));
        sent.push({ meta: payload.meta, created_at: new Date() });
        return 1;
      });
      // This month's alerts were sent: only the past periods can speak.
      budgetRepository.update.mockResolvedValue({ affected: 0 });
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date('2026-05-08T12:00:00.000Z'));
    });

    it("warns about last month's overspend, naming that month and how much of how much", async () => {
      budgetRepository.find.mockResolvedValue([budget()]);
      transactionRepository.createQueryBuilder.mockReturnValue(createQueryBuilderMock('150'));

      await service.checkBudgetAlerts('workspace-1', undefined, [april]);

      expect(pastNotices()).toEqual([
        expect.objectContaining({
          type: 'budget.exceeded',
          messageKey: 'budget.exceeded',
          messageParams: {
            budgetName: 'Groceries',
            percentUsed: 150,
            spent: { kind: 'money', amount: 150, currency: 'USD' },
            limit: { kind: 'money', amount: 100, currency: 'USD' },
            period: { kind: 'periods', items: [{ start: '2026-04-01', end: '2026-04-30', days: false }] },
          },
          entityId: 'budget-1',
          meta: expect.objectContaining({
            periodStarts: ['2026-04-01'],
            periods: [{ start: '2026-04-01', end: '2026-04-30', spentAmount: 150, percentUsed: 150 }],
          }),
        }),
      ]);
      // Its flags belong to this month: only this month's claims (100%, then 80%) touched them.
      expect(budgetRepository.update).toHaveBeenCalledTimes(2);
    });

    it('says nothing of the month before a budget created early on the 1st in Tokyo (#2038)', async () => {
      // 01:00 on 1 April in Tokyo is still 31 March in UTC: March was never the budget's.
      budgetRepository.find.mockResolvedValue([
        budget({ workspaceId: 'workspace-tokyo', createdAt: new Date('2026-03-31T16:00:00.000Z') }),
      ]);
      transactionRepository.createQueryBuilder.mockReturnValue(createQueryBuilderMock('150'));
      Object.assign(manager, {
        getRepository: () => ({
          findOne: vi.fn(async () => ({ id: 'workspace-tokyo', settings: { timeZone: 'Asia/Tokyo' } })),
        }),
      });

      try {
        await service.checkBudgetAlerts('workspace-tokyo', undefined, [new Date(2026, 2, 20), april]);

        expect(pastNotices().map(payload => payload.meta.periodStarts)).toEqual([['2026-04-01']]);
      } finally {
        Reflect.deleteProperty(manager, 'getRepository');
      }
    });

    it('names every month a bulk confirm pushed over in one notice per budget', async () => {
      budgetRepository.find.mockResolvedValue([budget()]);
      transactionRepository.createQueryBuilder.mockReturnValue(createQueryBuilderMock('150'));

      await service.checkBudgetAlerts('workspace-1', undefined, [
        new Date(2026, 1, 3),
        new Date(2026, 2, 9),
        april,
        new Date(2026, 3, 2),
      ]);

      expect(pastNotices()).toHaveLength(1);
      expect(pastNotices()[0].meta.periodStarts).toEqual(['2026-02-01', '2026-03-01', '2026-04-01']);
      // Three periods, each with its own figures: named by period, no single amount.
      expect(pastNotices()[0].messageKey).toBe('budget.exceeded.past');
      expect(Object.keys(pastNotices()[0].messageParams)).toEqual(['budgetName', 'period']);
    });

    it('leaves out a month told before: claimed by a past notice, or told while it was current', async () => {
      budgetRepository.find.mockResolvedValue([budget()]);
      transactionRepository.createQueryBuilder.mockReturnValue(createQueryBuilderMock('150'));
      // February was named in a past notice already: its claim is taken.
      claims.add('budget-1:2026-02-01');
      sent = [
        // An alert from before alerts named their period, sent in March.
        { meta: { budgetId: 'budget-1' }, created_at: new Date(2026, 2, 28) },
      ];

      await service.checkBudgetAlerts('workspace-1', undefined, [
        new Date(2026, 1, 3),
        new Date(2026, 2, 9),
        april,
      ]);

      expect(pastNotices().map(payload => payload.meta.periodStarts)).toEqual([['2026-04-01']]);
    });

    it('does not tell a month again after the alert sent while it was current was cleaned up (#2037)', async () => {
      // April, while it is current: the budget goes over and its alert goes out.
      vi.setSystemTime(new Date('2026-04-20T12:00:00.000Z'));
      budgetRepository.find.mockResolvedValue([
        budget({ currentPeriodStart: new Date('2026-04-01T00:00:00.000Z') }),
      ]);
      transactionRepository.createQueryBuilder.mockReturnValue(createQueryBuilderMock('150'));
      budgetRepository.update.mockResolvedValue({ affected: 1 });
      await service.checkBudgetAlerts('workspace-1');
      expect(notificationsService.createForWorkspaceMembers).toHaveBeenCalledWith(
        expect.objectContaining({ messageKey: 'budget.exceeded' }),
      );

      // Notifications older than 90 days are deleted; in August a late April row starts counting.
      sent = [];
      vi.setSystemTime(new Date('2026-08-08T12:00:00.000Z'));
      budgetRepository.find.mockResolvedValue([budget()]);
      budgetRepository.update.mockResolvedValue({ affected: 0 });
      await service.checkBudgetAlerts('workspace-1', undefined, [april]);

      expect(pastNotices()).toEqual([]);
    });

    it('tells a month once when two checks claim it at the same time, holding no transaction', async () => {
      budgetRepository.find.mockResolvedValue([budget()]);
      transactionRepository.createQueryBuilder.mockReturnValue(createQueryBuilderMock('150'));

      await Promise.all([
        service.checkBudgetAlerts('workspace-1', undefined, [april]),
        service.checkBudgetAlerts('workspace-1', undefined, [new Date(2026, 3, 3)]),
      ]);

      expect(pastNotices()).toHaveLength(1);
      expect(manager.transaction).not.toHaveBeenCalled();
    });

    it('says nothing of a month the budget did not exist in yet', async () => {
      budgetRepository.find.mockResolvedValue([budget({ createdAt: new Date(2026, 4, 2) })]);
      transactionRepository.createQueryBuilder.mockReturnValue(createQueryBuilderMock('150'));

      await service.checkBudgetAlerts('workspace-1', undefined, [april]);

      expect(pastNotices()).toEqual([]);
    });

    it('leaves a past month under its limit alone, and warns of no 80% after the fact', async () => {
      budgetRepository.find.mockResolvedValue([budget()]);
      transactionRepository.createQueryBuilder.mockReturnValue(createQueryBuilderMock('90'));

      await service.checkBudgetAlerts('workspace-1', undefined, [april]);

      expect(notificationsService.createForWorkspaceMembers).not.toHaveBeenCalled();
    });

    it("keeps to this month's flags for a row of this month, noting the period", async () => {
      budgetRepository.find.mockResolvedValue([budget()]);
      transactionRepository.createQueryBuilder.mockReturnValue(createQueryBuilderMock('150'));
      budgetRepository.update.mockResolvedValue({ affected: 1 });

      await service.checkBudgetAlerts('workspace-1', undefined, [new Date(2026, 4, 3)]);

      expect(notificationsService.createForWorkspaceMembers).toHaveBeenCalledTimes(1);
      expect(notificationsService.createForWorkspaceMembers).toHaveBeenCalledWith(
        expect.objectContaining({
          messageKey: 'budget.exceeded',
          meta: expect.objectContaining({ periodStart: '2026-05-01' }),
          // How much of how much, in the budget's currency, and for which month.
          messageParams: expect.objectContaining({
            spent: { kind: 'money', amount: 150, currency: 'USD' },
            limit: { kind: 'money', amount: 100, currency: 'USD' },
            period: {
              kind: 'periods',
              items: [{ start: '2026-05-01', end: '2026-05-31', days: false }],
            },
          }),
        }),
      );
      // Only this month's claim, kept for when its notification is gone: no past notice.
      expect(manager.query).toHaveBeenCalledTimes(1);
      expect(manager.query.mock.calls[0][1]).toEqual(['budget-1', ['2026-05-01'], 'workspace-1']);
      expect(pastNotices()).toEqual([]);
    });
  });

  describe('subcategories and rollover', () => {
    const categoryRepository = { find: vi.fn(), findOne: vi.fn() };
    const walletRepository = { findOne: vi.fn() };

    const withTree = () =>
      new BudgetsService(
        budgetRepository as any,
        transactionRepository as any,
        goalRepository as any,
        notificationsService as any,
        auditService as any,
        workspaceCurrencyStub() as never,
        categoryRepository as any,
        walletRepository as any,
      );
    const withRates = () =>
      new BudgetsService(
        budgetRepository as any,
        transactionRepository as any,
        goalRepository as any,
        notificationsService as any,
        auditService as any,
        workspaceCurrencyStub() as never,
        categoryRepository as any,
        walletRepository as any,
        { getRateOrNull: vi.fn() } as any,
      );

    const monthly = (extra: Record<string, unknown> = {}) => ({
      id: 'budget-1',
      workspaceId: 'workspace-1',
      categoryId: 'food',
      name: 'Food',
      limitAmount: 100,
      currency: 'USD',
      periodType: BudgetPeriodType.MONTHLY,
      currentPeriodStart: new Date('2026-05-01T00:00:00.000Z'),
      startsOn: null,
      endsOn: null,
      createdAt: new Date('2026-02-10T00:00:00.000Z'),
      ...extra,
    });

    beforeEach(() => {
      categoryRepository.find.mockReset();
      categoryRepository.findOne.mockReset();
      walletRepository.findOne.mockReset();
    });

    it('counts spending in subcategories against a budget on the parent', async () => {
      budgetRepository.find.mockResolvedValue([monthly()]);
      categoryRepository.find
        .mockResolvedValueOnce([{ id: 'groceries' }, { id: 'restaurants' }])
        .mockResolvedValueOnce([]);
      const builder = createQueryBuilderMock('40');
      transactionRepository.createQueryBuilder.mockReturnValue(builder);

      const [budget] = await withTree().findAll('workspace-1');

      expect(budget.spentAmount).toBe(40);
      expect(builder.andWhere).toHaveBeenCalledWith('t.category_id IN (:...categoryIds)', {
        categoryIds: ['food', 'groceries', 'restaurants'],
      });
      // Only what the user confirmed counts against a budget, and never a leg of a transfer.
      expect(builder.andWhere).toHaveBeenCalledWith(expect.stringContaining(flowsSql('t')));
      expect(builder.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('t.transfer_pair_id IS NULL AND'),
      );
    });

    it('carries the leftover of earlier periods into the current one', async () => {
      budgetRepository.find.mockResolvedValue([monthly({ rolloverMode: BudgetRolloverMode.CARRY })]);
      categoryRepository.find.mockResolvedValue([]);
      const current = createQueryBuilderMock('50');
      const history = {
        select: vi.fn().mockReturnThis(),
        addSelect: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        groupBy: vi.fn().mockReturnThis(),
        addGroupBy: vi.fn().mockReturnThis(),
        // February (budget created on the 10th), March, April: 100 − 30, 100 − 0, 100 − 120.
        getRawMany: vi.fn().mockResolvedValue([
          { date: '2026-02-20', each: '30', count: '1' },
          { date: '2026-04-15', each: '120', count: '1' },
        ]),
      };
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(current)
        .mockReturnValueOnce(history);

      const [budget] = await withTree().findAll('workspace-1');

      // Feb 100 − 30 = 70, Mar 170 − 0 = 170, Apr 270 − 120 = 150 carried → 250 available.
      expect(budget.carriedAmount).toBe(150);
      expect(budget.availableAmount).toBe(250);
      expect(budget.percentUsed).toBe(20);
      // History starts with the period the budget was created in, whole, like the current one.
      expect(history.andWhere).toHaveBeenCalledWith('t.transaction_date >= :start', {
        start: new Date(2026, 1, 1),
      });
      expect(history.andWhere).toHaveBeenCalledWith(expect.stringContaining(flowsSql('t')));
      expect(history.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('t.transfer_pair_id IS NULL AND'),
      );
    });

    it('alerts with the limit and the carry named apart, never their sum as its limit', async () => {
      budgetRepository.find.mockResolvedValue([monthly({ rolloverMode: BudgetRolloverMode.CARRY })]);
      budgetRepository.update.mockResolvedValue({ affected: 1 });
      // The alerted period is claimed once the notice is written.
      Object.assign(budgetRepository, { manager: { query: vi.fn().mockResolvedValue([]) } });
      categoryRepository.find.mockResolvedValue([]);
      const history = {
        select: vi.fn().mockReturnThis(),
        addSelect: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        groupBy: vi.fn().mockReturnThis(),
        addGroupBy: vi.fn().mockReturnThis(),
        // As above: 150 carried in, 250 available this month.
        getRawMany: vi.fn().mockResolvedValue([
          { date: '2026-02-20', each: '30', count: '1' },
          { date: '2026-04-15', each: '120', count: '1' },
        ]),
      };
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(createQueryBuilderMock('260'))
        .mockReturnValueOnce(history);

      await withTree().checkBudgetAlerts('workspace-1');

      expect(notificationsService.createForWorkspaceMembers).toHaveBeenCalledWith(
        expect.objectContaining({
          messageKey: 'budget.exceeded.carried_in',
          messageParams: expect.objectContaining({
            spent: { kind: 'money', amount: 260, currency: 'USD' },
            available: { kind: 'money', amount: 250, currency: 'USD' },
            limit: { kind: 'money', amount: 100, currency: 'USD' },
            carried: { kind: 'money', amount: 150, currency: 'USD' },
          }),
        }),
      );
    });

    it('carries the period the budget was created in when that was its last day (#1871)', async () => {
      // Created on 28 February in the afternoon: February was its first period, as on the day it was made.
      const createdAt = new Date(2026, 1, 28, 15, 0);
      budgetRepository.find.mockResolvedValue([
        monthly({ rolloverMode: BudgetRolloverMode.CARRY, createdAt }),
      ]);
      categoryRepository.find.mockResolvedValue([]);
      const history = {
        ...createQueryBuilderMock('0'),
        getRawMany: vi.fn().mockResolvedValue([
          { date: '2026-02-28', each: '30', count: '1' },
          { date: '2026-04-15', each: '120', count: '1' },
        ]),
      };
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(createQueryBuilderMock('50'))
        .mockReturnValueOnce(history);

      const [budget] = await withTree().findAll('workspace-1');

      // Feb 100 − 30 = 70, Mar 170 − 0 = 170, Apr 270 − 120 = 150 carried → 250 available.
      expect(budget.carriedAmount).toBe(150);
      expect(budget.availableAmount).toBe(250);
      expect(history.andWhere).toHaveBeenCalledWith('t.transaction_date >= :start', {
        start: new Date(2026, 1, 1),
      });
    });

    it('starts the carry on the day the budget was created in the workspace zone (#2038)', async () => {
      // 01:00 on 1 May in Tokyo is still 30 April in UTC: April was never the budget's.
      const createdAt = new Date('2026-04-30T16:00:00.000Z');
      const inTokyo = {
        ...budgetRepository,
        manager: {
          getRepository: () => ({
            findOne: vi.fn(async () => ({ id: 'workspace-1', settings: { timeZone: 'Asia/Tokyo' } })),
          }),
        },
      };
      budgetRepository.find.mockResolvedValue([
        monthly({ rolloverMode: BudgetRolloverMode.CARRY, createdAt }),
      ]);
      categoryRepository.find.mockResolvedValue([]);
      transactionRepository.createQueryBuilder.mockReturnValue({
        ...createQueryBuilderMock('0'),
        getRawMany: vi.fn().mockResolvedValue([]),
      });
      const service = new BudgetsService(
        inTokyo as any,
        transactionRepository as any,
        goalRepository as any,
        notificationsService as any,
        auditService as any,
        workspaceCurrencyStub() as never,
        categoryRepository as any,
        walletRepository as any,
      );

      const [budget] = await service.findAll('workspace-1');

      expect(budget.carriedAmount).toBe(0);
      expect(budget.availableAmount).toBe(100);
    });

    it.each([
      // Overspent by 300 in the first week, then on the limit: the dent stays until covered.
      { first: '400', rest: '100', carried: -300, available: -200 },
      // Twenty saved every week keeps adding up past a dozen weeks.
      { first: '80', rest: '80', carried: 280, available: 380 },
    ])('carries from the budget\'s first period, not just the last dozen ($available)', async ({
      first,
      rest,
      carried,
      available,
    }) => {
      // Fourteen settled weeks before the current one (Mon 4 May 2026): the first began 26 Jan.
      const weeks = Array.from({ length: 14 }, (_, index) => new Date(2026, 0, 26 + index * 7));
      budgetRepository.find.mockResolvedValue([
        monthly({
          periodType: BudgetPeriodType.WEEKLY,
          rolloverMode: BudgetRolloverMode.CARRY,
          createdAt: weeks[0],
        }),
      ]);
      categoryRepository.find.mockResolvedValue([]);
      const history = {
        ...createQueryBuilderMock('0'),
        getRawMany: vi.fn().mockResolvedValue(
          weeks.map((monday, index) => ({
            date: new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 1),
            each: index === 0 ? first : rest,
            count: '1',
          })),
        ),
      };
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(createQueryBuilderMock('0'))
        .mockReturnValueOnce(history);

      const [budget] = await withTree().findAll('workspace-1');

      expect(budget.carriedAmount).toBe(carried);
      expect(budget.availableAmount).toBe(available);
      // The whole history is one query, however long the budget has run.
      expect(transactionRepository.createQueryBuilder).toHaveBeenCalledTimes(2);
      expect(history.andWhere).toHaveBeenCalledWith('t.transaction_date >= :start', {
        start: weeks[0],
      });
    });

    it('ends the carry walk on a window that starts in year 100', async () => {
      budgetRepository.find.mockResolvedValue([
        monthly({ rolloverMode: BudgetRolloverMode.CARRY, startsOn: '0100-01-01' }),
      ]);
      categoryRepository.find.mockResolvedValue([]);
      transactionRepository.createQueryBuilder.mockImplementation(() => createQueryBuilderMock('0'));

      const [budget] = await withTree().findAll('workspace-1');

      // Unspent since 0100 is capped at ROLLOVER_MAX_PERIODS months of 100 each.
      expect(budget.carriedAmount).toBe(300_000);
      expect(transactionRepository.createQueryBuilder).toHaveBeenCalledTimes(2);
    });

    it('tells what an expense would do to the budgets up the category tree and to the account', async () => {
      categoryRepository.findOne
        .mockResolvedValueOnce({ id: 'groceries', parentId: 'food' })
        .mockResolvedValueOnce({ id: 'food', parentId: null });
      budgetRepository.find.mockResolvedValue([monthly({ category: { name: 'Food' } })]);
      categoryRepository.find.mockResolvedValue([]);
      walletRepository.findOne.mockResolvedValue({
        id: 'wallet-1',
        name: 'Cash',
        currency: 'USD',
        initialBalance: 10,
      });
      const spent = createQueryBuilderMock('80');
      const ledger: Record<string, any> = {};
      for (const method of ['select', 'addSelect', 'where', 'andWhere', 'groupBy', 'addGroupBy', 'orderBy']) {
        ledger[method] = vi.fn(() => ledger);
      }
      ledger.getRawMany = vi.fn().mockResolvedValue([
        { walletId: 'wallet-1', currency: 'USD', date: '2026-05-02', net: '5', count: '1' },
      ]);
      transactionRepository.createQueryBuilder.mockReturnValueOnce(spent).mockReturnValueOnce(ledger);

      const impact = await withRates().getImpact('workspace-1', {
        categoryId: 'groceries',
        amount: 30,
        currency: 'USD',
        walletId: 'wallet-1',
      });

      expect(budgetRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ workspaceId: 'workspace-1' }) }),
      );
      expect(impact.budgets).toEqual([
        expect.objectContaining({ id: 'budget-1', remainingAfter: -10, exceeds: true }),
      ]);
      expect(impact.account).toEqual(
        expect.objectContaining({ name: 'Cash', balance: 15, balanceAfter: -15, overdraws: true }),
      );
      expect(ledger.where).toHaveBeenCalledWith('transaction.workspaceId = :workspaceId', {
        workspaceId: 'workspace-1',
      });
      expect(walletRepository.findOne).toHaveBeenCalledWith({
        where: { id: 'wallet-1', workspaceId: 'workspace-1', isActive: true },
      });
    });

    it('reads the account with a row in another currency at its own day, as the Accounts page does', async () => {
      categoryRepository.findOne.mockResolvedValueOnce({ id: 'groceries', parentId: null });
      budgetRepository.find.mockResolvedValue([]);
      categoryRepository.find.mockResolvedValue([]);
      walletRepository.findOne.mockResolvedValue({
        id: 'wallet-1',
        name: 'Checking',
        currency: 'USD',
        initialBalance: 2000,
      });
      const ledger: Record<string, any> = {};
      for (const method of ['select', 'addSelect', 'where', 'andWhere', 'groupBy', 'addGroupBy', 'orderBy']) {
        ledger[method] = vi.fn(() => ledger);
      }
      ledger.getRawMany = vi.fn().mockResolvedValue([
        { walletId: 'wallet-1', currency: 'JPY', date: '2026-05-02', net: '-10000', count: '1' },
      ]);
      transactionRepository.createQueryBuilder.mockReturnValueOnce(ledger);
      const getRateOrNull = vi.fn(async (from: string, to: string, date: string) =>
        from === 'JPY' && to === 'USD' && date === '2026-05-02' ? 0.0065 : null,
      );
      const service = new BudgetsService(
        budgetRepository as any,
        transactionRepository as any,
        goalRepository as any,
        notificationsService as any,
        auditService as any,
        workspaceCurrencyStub() as never,
        categoryRepository as any,
        walletRepository as any,
        { getRateOrNull } as any,
      );

      const impact = await service.getImpact('workspace-1', {
        categoryId: 'groceries',
        amount: 100,
        currency: 'USD',
        walletId: 'wallet-1',
      });

      // 2,000 USD less 10,000 JPY at 0.0065, not less 10,000 USD.
      expect(impact.account).toEqual(
        expect.objectContaining({ balance: 1935, balanceAfter: 1835, overdraws: false }),
      );
    });

    it('keeps a budget the entry has no rate into, with nothing claimed about it', async () => {
      categoryRepository.findOne.mockResolvedValueOnce({ id: 'food', parentId: null });
      budgetRepository.find.mockResolvedValue([monthly({ category: { name: 'Food' } })]);
      categoryRepository.find.mockResolvedValue([]);
      transactionRepository.createQueryBuilder.mockReturnValueOnce(createQueryBuilderMock('80'));

      const impact = await withTree().getImpact('workspace-1', {
        categoryId: 'food',
        amount: 30,
        currency: 'XTS',
      });

      expect(impact.budgets).toEqual([
        expect.objectContaining({ id: 'budget-1', remainingAfter: null, exceeds: null }),
      ]);
      expect(impact.missingRates).toEqual(['XTS']);
    });

    it('touches no account when the expense names none', async () => {
      categoryRepository.findOne.mockResolvedValueOnce({ id: 'groceries', parentId: null });
      budgetRepository.find.mockResolvedValue([]);
      categoryRepository.find.mockResolvedValue([]);

      const impact = await withTree().getImpact('workspace-1', {
        categoryId: 'groceries',
        amount: 30,
        currency: 'USD',
      });

      expect(impact.account).toBeNull();
      expect(walletRepository.findOne).not.toHaveBeenCalled();
    });
  });

  describe('audit trail', () => {
    const stored = () => ({
      id: 'budget-1',
      workspaceId: 'workspace-1',
      categoryId: 'category-1',
      name: 'Rent',
      limitAmount: '10000.00',
      currency: 'KZT',
      periodType: BudgetPeriodType.MONTHLY,
      goalId: null,
      startsOn: null,
      endsOn: null,
    });

    it('records the creation with the workspace and the acting user', async () => {
      budgetRepository.findOne.mockResolvedValue(null);
      budgetRepository.save.mockImplementation(async (data: any) => ({ id: 'budget-new', ...data }));

      await service.create('workspace-1', 'user-1', {
        name: 'Rent',
        categoryId: 'category-1',
        limitAmount: 10000,
        currency: 'KZT',
        periodType: BudgetPeriodType.MONTHLY,
      });

      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'workspace-1',
          actorId: 'user-1',
          entityType: EntityType.BUDGET,
          entityId: 'budget-new',
          action: AuditAction.CREATE,
          diff: { before: null, after: expect.objectContaining({ name: 'Rent', limitAmount: 10000 }) },
        }),
      );
    });

    it('records an update as before and after, without flagging an untouched decimal limit', async () => {
      budgetRepository.findOne.mockResolvedValue(stored());
      budgetRepository.save.mockImplementation(async (data: any) => data);

      await service.update('budget-1', 'workspace-1', 'user-1', { name: 'Rent 2027' });

      const event = auditService.createEvent.mock.calls[0][0];
      expect(event).toMatchObject({
        workspaceId: 'workspace-1',
        actorId: 'user-1',
        entityType: EntityType.BUDGET,
        entityId: 'budget-1',
        action: AuditAction.UPDATE,
      });
      expect(event.diff.before).toMatchObject({ name: 'Rent', limitAmount: 10000 });
      expect(event.diff.after).toMatchObject({ name: 'Rent 2027', limitAmount: 10000 });
    });

    it('records the deletion', async () => {
      budgetRepository.findOne.mockResolvedValue(stored());

      await service.remove('budget-1', 'workspace-1', 'user-1');

      expect(budgetRepository.remove).toHaveBeenCalled();
      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'workspace-1',
          entityType: EntityType.BUDGET,
          entityId: 'budget-1',
          action: AuditAction.DELETE,
          diff: { before: expect.objectContaining({ name: 'Rent' }), after: null },
        }),
      );
    });

    it('does not fail the change when the audit write fails', async () => {
      budgetRepository.findOne.mockResolvedValue(stored());
      auditService.createEvent.mockRejectedValue(new Error('audit down'));

      await expect(service.remove('budget-1', 'workspace-1', 'user-1')).resolves.toBeUndefined();
      expect(budgetRepository.remove).toHaveBeenCalled();
    });
  });

  it('resets alert flags of ordinary workspaces only, leaving a past version as it was copied', async () => {
    budgetRepository.find.mockResolvedValue([]);

    await service.resetPeriodAlertFlags();

    const standard = { kind: WorkspaceKind.STANDARD };
    expect(budgetRepository.find).toHaveBeenCalledWith({
      where: [
        { alertAt80Sent: true, workspace: standard },
        { alertAt100Sent: true, workspace: standard },
      ],
    });
  });
  describe('subscription reserve', () => {
    // Today is 2026-05-08 (fake timers): a monthly budget's period runs to 2026-05-31.
    const workspaceId = 'workspace-1';
    const subscriptionRepository = createRepoMock();
    const chargeRepository = createRepoMock();
    const exchangeRatesService = { getRateOrNull: vi.fn() };
    const budget = (over: Record<string, unknown> = {}) => ({
      id: 'budget-fun',
      workspaceId,
      categoryId: 'category-1',
      name: 'Fun money',
      limitAmount: 100,
      currency: 'USD',
      periodType: BudgetPeriodType.MONTHLY,
      currentPeriodStart: new Date(2026, 4, 1),
      startsOn: null,
      endsOn: null,
      ...over,
    });
    const subscription = (over: Record<string, unknown>) => ({
      id: 'sub-music',
      budgetId: 'budget-fun',
      vendorName: 'ACME Music',
      amount: '5.00',
      currency: 'USD',
      frequency: SubscriptionFrequency.WEEKLY,
      nextChargeDate: '2026-05-11',
      ...over,
    });

    beforeEach(() => {
      transactionRepository.createQueryBuilder.mockReturnValue(createQueryBuilderMock('0'));
      chargeRepository.find.mockResolvedValue([]);
      exchangeRatesService.getRateOrNull.mockImplementation(async (from: string) =>
        from === 'EUR' ? 1.1 : null,
      );
      service = new BudgetsService(
        budgetRepository as any,
        transactionRepository as any,
        goalRepository as any,
        notificationsService as any,
        auditService as any,
        workspaceCurrencyStub() as never,
        categoryRepository as any,
        undefined,
        exchangeRatesService as any,
        undefined,
        subscriptionRepository as any,
        chargeRepository as any,
      );
    });

    it("reserves a weekly subscription's remaining dates in a monthly budget, in its currency", async () => {
      budgetRepository.find.mockResolvedValue([budget(), budget({ id: 'budget-other', name: 'Work' })]);
      subscriptionRepository.find.mockResolvedValue([
        // 11, 18 and 25 May: three charges of 5 USD.
        subscription({}),
        // 20 May, 10 EUR at 1.1.
        subscription({
          id: 'sub-cloud',
          vendorName: 'Example Cloud',
          amount: '10.00',
          currency: 'EUR',
          frequency: SubscriptionFrequency.MONTHLY,
          nextChargeDate: '2026-05-20',
        }),
        // No rate from GBP: the reserve is unknown, never the other two alone.
        subscription({ id: 'sub-gbp', vendorName: 'Example Radio', currency: 'GBP' }),
        // Paid from another budget.
        subscription({ id: 'sub-other', budgetId: 'budget-other', vendorName: 'Example Tools' }),
      ]);

      const [fun, other] = await service.findAll(workspaceId);

      // One query for every budget in the list, active subscriptions only.
      expect(subscriptionRepository.find).toHaveBeenCalledTimes(1);
      expect(subscriptionRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            workspaceId,
            status: SubscriptionStatus.ACTIVE,
            budgetId: In(['budget-fun', 'budget-other']),
          },
        }),
      );
      expect(fun.subscriptionReserve).toEqual({
        amount: null,
        items: [
          { subscriptionId: 'sub-music', vendorName: 'ACME Music', amount: 15 },
          { subscriptionId: 'sub-cloud', vendorName: 'Example Cloud', amount: 11 },
          { subscriptionId: 'sub-gbp', vendorName: 'Example Radio', amount: null },
        ],
      });
      expect(fun.missing).toEqual([{ currency: 'GBP', firstDay: '2026-05-08' }]);
      expect(other.subscriptionReserve).toEqual({
        amount: 15,
        items: [{ subscriptionId: 'sub-other', vendorName: 'Example Tools', amount: 15 }],
      });
    });

    it('reserves nothing for charges before today, and stops at the end of the period', async () => {
      budgetRepository.find.mockResolvedValue([budget()]);
      // A stale next charge (1 May) is caught up: 8, 15, 22 and 29 May are still to come.
      subscriptionRepository.find.mockResolvedValue([subscription({ nextChargeDate: '2026-05-01' })]);

      const [fun] = await service.findAll(workspaceId);

      expect(fun.subscriptionReserve.amount).toBe(20);
    });

    it('does not reserve a charge already paid ahead of its date', async () => {
      budgetRepository.find.mockResolvedValue([budget()]);
      // Paid on 6 May for the 20 May charge: the next charge stays on the 20th.
      subscriptionRepository.find.mockResolvedValue([
        subscription({
          frequency: SubscriptionFrequency.MONTHLY,
          amount: '10.00',
          nextChargeDate: '2026-05-20',
        }),
      ]);
      chargeRepository.find.mockResolvedValue([
        { subscriptionId: 'sub-music', chargeDate: '2026-05-06', expectedDate: '2026-05-20' },
        // April's charge paid on its day: the May payment is an early one, not April's late one.
        { subscriptionId: 'sub-music', chargeDate: '2026-04-20', expectedDate: '2026-04-20' },
      ]);

      const [fun] = await service.findAll(workspaceId);

      expect(chargeRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            workspaceId,
            subscriptionId: In(['sub-music']),
            // 19 months of payments: the charge before a coming one, an annual one paid up to half a year early included.
            chargeDate: MoreThanOrEqual('2024-10-08'),
          },
        }),
      );
      expect(fun.subscriptionReserve).toEqual({ amount: 0, items: [] });
    });

    it("still reserves the next charge when a past period's payment was recorded against it (#608)", async () => {
      budgetRepository.find.mockResolvedValue([budget()]);
      // Posted on 21 Apr for the 20 Apr charge, linked after the schedule had moved on to 20 May.
      subscriptionRepository.find.mockResolvedValue([
        subscription({
          frequency: SubscriptionFrequency.MONTHLY,
          amount: '10.00',
          nextChargeDate: '2026-05-20',
        }),
      ]);
      chargeRepository.find.mockResolvedValue([
        { subscriptionId: 'sub-music', chargeDate: '2026-04-21', expectedDate: '2026-05-20' },
      ]);

      const [fun] = await service.findAll(workspaceId);

      expect(fun.subscriptionReserve.amount).toBe(10);
    });

    it('reserves one charge on the billing day from a next charge clamped to a short month (#1842)', async () => {
      // A month that starts on its last day: on 30 Apr the running month is 30 Apr - 30 May.
      vi.setSystemTime(new Date(2027, 3, 30, 12));
      const payPeriods = { contextFor: vi.fn().mockResolvedValue({ monthStart: { kind: 'day', day: 31 } }) };
      const lastDayMonth = new BudgetsService(
        budgetRepository as any,
        transactionRepository as any,
        goalRepository as any,
        notificationsService as any,
        auditService as any,
        workspaceCurrencyStub() as never,
        categoryRepository as any,
        undefined,
        exchangeRatesService as any,
        undefined,
        subscriptionRepository as any,
        chargeRepository as any,
        payPeriods as never,
      );
      budgetRepository.find.mockResolvedValue([budget({ currentPeriodStart: new Date(2027, 3, 30) })]);
      // Billed on the 31st, next due 30 Apr: the one after is 31 May, past the period's end.
      subscriptionRepository.find.mockResolvedValue([
        subscription({
          frequency: SubscriptionFrequency.MONTHLY,
          billingDay: 31,
          amount: '10.00',
          nextChargeDate: '2027-04-30',
        }),
      ]);

      const [fun] = await lastDayMonth.findAll(workspaceId);

      expect(fun.subscriptionReserve).toEqual({
        amount: 10,
        items: [{ subscriptionId: 'sub-music', vendorName: 'ACME Music', amount: 10 }],
      });
    });

    it('reserves nothing for a budget whose window has closed', async () => {
      budgetRepository.find.mockResolvedValue([budget({ endsOn: '2026-04-30' })]);
      subscriptionRepository.find.mockResolvedValue([subscription({})]);

      const [fun] = await service.findAll(workspaceId);

      expect(fun.subscriptionReserve).toEqual({ amount: 0, items: [] });
    });

    it('answers an empty reserve on a single budget with no subscriptions', async () => {
      budgetRepository.findOne.mockResolvedValue(budget());
      subscriptionRepository.find.mockResolvedValue([]);

      const fun = await service.findOne('budget-fun', workspaceId);

      expect(fun.subscriptionReserve).toEqual({ amount: 0, items: [] });
      expect(chargeRepository.find).not.toHaveBeenCalled();
    });
  });
});
