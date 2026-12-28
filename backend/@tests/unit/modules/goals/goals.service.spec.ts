import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Goal, GoalContribution } from '@/entities';
import { AuditAction, EntityType } from '@/entities/audit-event.entity';
import { GoalProgressService } from '@/modules/goals/goal-progress.service';
import { GoalsService } from '@/modules/goals/goals.service';
import { workspaceCurrencyStub } from '../../../helpers/workspace-currency-stub';

import { walletLedgers } from '@/modules/wallets/wallet-ledger';
vi.mock('@/modules/wallets/wallet-ledger', () => ({ walletLedgers: vi.fn(async () => new Map()) }));

const WORKSPACE_ID = 'workspace-1';
const USER_ID = 'user-1';

function goal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'goal-1',
    workspaceId: WORKSPACE_ID,
    name: 'Подушка безопасности',
    targetAmount: 1000,
    currency: 'KZT',
    targetDate: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  } as Goal;
}

function contribution(amount: number, overrides: Partial<GoalContribution> = {}): GoalContribution {
  return {
    id: `contribution-${amount}`,
    goalId: 'goal-1',
    workspaceId: WORKSPACE_ID,
    amount,
    contributionDate: '2026-02-01',
    note: null,
    createdAt: new Date('2026-02-01T00:00:00.000Z'),
    ...overrides,
  } as GoalContribution;
}

function createService(options: {
  goals?: Goal[];
  contributions?: GoalContribution[];
  totals?: Array<{ goalId: string; total: string }>;
  monthlyTotals?: Array<{ goalId: string; total: string }>;
  /** Accounts a goal may follow, as the wallet repository finds them. */
  wallets?: Array<Record<string, unknown>>;
  /** Dated contributions the sums are read from, honouring each query's date bounds. */
  ledger?: Array<{ goalId: string; amount: number; date: string }>;
}) {
  const goals = options.goals ?? [];
  const contributions = options.contributions ?? [];
  // A month-scoped list runs the month sum first and the all-time sum second,
  // so the stub answers in that order.
  const pending = options.monthlyTotals ? [options.monthlyTotals] : [];
  // The all-time sums, moved by what a locked transaction saves or deletes, so the
  // check after the write sees it as Postgres would.
  const sums = new Map((options.totals ?? []).map(row => [row.goalId, Number(row.total)]));
  const stored = () => [...sums].map(([goalId, total]) => ({ goalId, total: String(total) }));
  const move = (goalId: string, amount: number) =>
    sums.set(goalId, (sums.get(goalId) ?? 0) + amount);

  const queryBuilder: any = {
    select: vi.fn(() => queryBuilder),
    addSelect: vi.fn(() => queryBuilder),
    where: vi.fn(() => queryBuilder),
    andWhere: vi.fn(() => queryBuilder),
    groupBy: vi.fn(() => queryBuilder),
    getRawMany: vi.fn(async () => pending.shift() ?? stored()),
  };

  const goalRepository = {
    create: vi.fn((data: Partial<Goal>) => data as Goal),
    save: vi.fn(async (data: Goal) => data),
    find: vi.fn(async () => goals),
    findOne: vi.fn(async () => goals[0] ?? null),
    softRemove: vi.fn(async (data: Goal) => data),
  } as any;
  // Withdrawals and removed deposits run in a transaction that locks the goal row and writes through it.
  goalRepository.manager = {
    transaction: vi.fn(async (work: (manager: unknown) => unknown) =>
      work({
        getRepository: () => ({
          findOne: vi.fn(async () => goals[0] ?? null),
          createQueryBuilder: () => queryBuilder,
        }),
        save: (data: GoalContribution) => {
          move(data.goalId, Number(data.amount));
          return contributionRepository.save(data);
        },
        delete: (_entity: unknown, where: { id: string }) => {
          const row = contributions.find(found => found.id === where.id);
          if (row) move(row.goalId, -Number(row.amount));
          return contributionRepository.delete(where);
        },
      }),
    ),
  };

  // With a ledger, every query is its own builder that sums the rows its bounds let in.
  const ledgerBuilder = () => {
    const bounds: { from?: string; before?: string } = {};
    const builder: any = {
      select: vi.fn(() => builder),
      addSelect: vi.fn(() => builder),
      where: vi.fn(() => builder),
      andWhere: vi.fn((_clause: string, params?: { from?: string; before?: string }) => {
        Object.assign(bounds, params?.from ? { from: params.from } : {});
        Object.assign(bounds, params?.before ? { before: params.before } : {});
        return builder;
      }),
      groupBy: vi.fn(() => builder),
      getRawMany: vi.fn(async () => {
        const totals = new Map<string, number>();
        for (const row of options.ledger ?? []) {
          if ((bounds.from && row.date < bounds.from) || (bounds.before && row.date >= bounds.before)) {
            continue;
          }
          totals.set(row.goalId, (totals.get(row.goalId) ?? 0) + row.amount);
        }
        return [...totals].map(([goalId, total]) => ({ goalId, total: String(total) }));
      }),
    };
    return builder;
  };

  const contributionRepository = {
    create: vi.fn((data: Partial<GoalContribution>) => data as GoalContribution),
    save: vi.fn(async (data: GoalContribution) => data),
    find: vi.fn(async () => contributions),
    findOne: vi.fn(async () => contributions[0] ?? null),
    remove: vi.fn(async (data: GoalContribution) => data),
    delete: vi.fn(async (where: { id: string }) => ({
      affected: contributions.some(row => row.id === where.id) ? 1 : 0,
    })),
    exists: vi.fn(async () => contributions.length > 0),
    createQueryBuilder: vi.fn(() => (options.ledger ? ledgerBuilder() : queryBuilder)),
  } as any;

  const auditService = { createEvent: vi.fn(async () => ({})) } as any;

  const wallets = options.wallets ?? [];
  const walletRepository = {
    find: vi.fn(async () => wallets),
    findOne: vi.fn(async ({ where }: any) => wallets.find(w => w.id === where.id) ?? null),
    exists: vi.fn(async ({ where }: any) =>
      wallets.some(w => w.id === where.id && w.isActive === where.isActive),
    ),
  } as any;
  const progressService = new GoalProgressService(
    contributionRepository,
    walletRepository,
    { createQueryBuilder: vi.fn() } as never,
    { getRateOrNull: vi.fn(async () => null), workspaceCurrency: vi.fn(async () => 'EUR') } as never,
  );

  return {
    service: new GoalsService(
      goalRepository,
      contributionRepository,
      auditService,
      workspaceCurrencyStub() as never,
      { describe: vi.fn(async () => new Map()) } as never,
      progressService,
    ),
    goalRepository,
    walletRepository,
    contributionRepository,
    auditService,
    queryBuilder,
  };
}

describe('GoalsService', () => {
  it('derives progress from the contribution log rather than a stored total', async () => {
    const { service } = createService({
      goals: [goal()],
      totals: [{ goalId: 'goal-1', total: '250' }],
    });

    const [result] = await service.findAll(WORKSPACE_ID);

    expect(result).toMatchObject({
      currentAmount: 250,
      remaining: 750,
      percent: 25,
      isReached: false,
    });
  });

  it('sums the whole workspace in one query instead of one per goal', async () => {
    const { service, contributionRepository } = createService({
      goals: [goal(), goal({ id: 'goal-2', name: 'Отпуск' })],
      totals: [
        { goalId: 'goal-1', total: '100' },
        { goalId: 'goal-2', total: '400' },
      ],
    });

    const results = await service.findAll(WORKSPACE_ID);

    expect(results.map(item => item.currentAmount)).toEqual([100, 400]);
    expect(contributionRepository.createQueryBuilder).toHaveBeenCalledTimes(1);
  });

  it('keeps only the goals that moved in the asked-for month, with that month\'s amount', async () => {
    const { service, contributionRepository } = createService({
      goals: [goal(), goal({ id: 'goal-2', name: 'Отпуск' })],
      monthlyTotals: [{ goalId: 'goal-2', total: '400' }],
      totals: [{ goalId: 'goal-2', total: '900' }],
    });

    const results = await service.findAll(WORKSPACE_ID, '2026-02');

    expect(results.map(item => item.id)).toEqual(['goal-2']);
    expect(results[0]).toMatchObject({ currentAmount: 900, contributedInMonth: 400 });
    expect(contributionRepository.createQueryBuilder).toHaveBeenCalledTimes(2);
  });

  it('keeps a goal in the month list when its account’s movement cannot be told', async () => {
    const ledger = new Map([['wallet-1', { days: [{ date: '2026-02-03', net: 300 }] }]]);
    vi.mocked(walletLedgers).mockResolvedValue(ledger as never);
    const { service } = createService({
      goals: [goal({ walletId: 'wallet-1' })],
      wallets: [
        { id: 'wallet-1', name: 'Jar', currency: 'ZZQ', isActive: true, initialBalance: 0 },
      ],
    });

    const results = await service.findAll(WORKSPACE_ID, '2026-02');
    vi.mocked(walletLedgers).mockResolvedValue(new Map());

    expect(results.map(item => [item.id, item.contributedInMonth])).toEqual([['goal-1', null]]);
  });

  it('bounds the month half-open so December rolls into the next year', async () => {
    const { service, queryBuilder } = createService({
      goals: [goal()],
      monthlyTotals: [{ goalId: 'goal-1', total: '50' }],
      totals: [{ goalId: 'goal-1', total: '50' }],
    });

    await service.findAll(WORKSPACE_ID, '2026-12');

    expect(queryBuilder.andWhere).toHaveBeenCalledWith(expect.stringContaining('>= :from'), {
      from: '2026-12-01',
    });
    expect(queryBuilder.andWhere).toHaveBeenCalledWith(expect.stringContaining('< :before'), {
      before: '2027-01-01',
    });
  });

  it('counts a month\'s progress only up to that month\'s end', async () => {
    const { service, queryBuilder } = createService({
      goals: [goal()],
      monthlyTotals: [{ goalId: 'goal-1', total: '50' }],
      totals: [{ goalId: 'goal-1', total: '300' }],
    });

    await service.findAll(WORKSPACE_ID, '2026-02');

    expect(queryBuilder.andWhere).toHaveBeenCalledWith(expect.stringContaining('< :before'), {
      before: '2026-03-01',
    });
  });

  it("leaves out of a month's progress what was put aside after that month", async () => {
    const { service } = createService({
      goals: [goal()],
      ledger: [
        { goalId: 'goal-1', amount: 100, date: '2026-01-20' },
        { goalId: 'goal-1', amount: 50, date: '2026-02-10' },
        { goalId: 'goal-1', amount: 700, date: '2026-03-05' },
      ],
    });

    const [result] = await service.findAll(WORKSPACE_ID, '2026-02');

    expect(result).toMatchObject({ currentAmount: 150, contributedInMonth: 50 });
  });

  it('leaves the plain list untouched by the month filter', async () => {
    const { service, contributionRepository } = createService({
      goals: [goal()],
      totals: [{ goalId: 'goal-1', total: '250' }],
    });

    const [result] = await service.findAll(WORKSPACE_ID);

    expect(result.contributedInMonth).toBeUndefined();
    expect(contributionRepository.createQueryBuilder).toHaveBeenCalledTimes(1);
  });

  it('treats a goal with no contributions as empty, not as an error', async () => {
    const { service } = createService({ goals: [goal()], totals: [] });

    const [result] = await service.findAll(WORKSPACE_ID);

    expect(result.currentAmount).toBe(0);
    expect(result.percent).toBe(0);
  });

  it('marks an overshot goal reached and never reports negative remaining', async () => {
    const { service } = createService({
      goals: [goal()],
      totals: [{ goalId: 'goal-1', total: '1200' }],
    });

    const [result] = await service.findAll(WORKSPACE_ID);

    expect(result.isReached).toBe(true);
    expect(result.remaining).toBe(0);
    expect(result.percent).toBe(120);
  });

  it('nets withdrawals against deposits', async () => {
    const { service } = createService({
      goals: [goal()],
      contributions: [contribution(500), contribution(-200)],
      totals: [{ goalId: 'goal-1', total: '300' }],
    });

    const result = await service.findOne('goal-1', WORKSPACE_ID);

    expect(result.currentAmount).toBe(300);
    expect(result.contributions).toHaveLength(2);
  });

  it('defaults a contribution to today when no date is given', async () => {
    const { service, contributionRepository } = createService({
      goals: [goal()],
      contributions: [],
    });

    await service.addContribution('goal-1', WORKSPACE_ID, USER_ID, { amount: 100 });

    expect(contributionRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 100,
        contributionDate: new Date().toISOString().slice(0, 10),
        workspaceId: WORKSPACE_ID,
        createdById: USER_ID,
      }),
    );
  });

  // #1365: €350 saved, a withdrawal of €1,000 would leave the goal at -€650.
  it('refuses a withdrawal larger than what was saved', async () => {
    const { service, auditService } = createService({
      goals: [goal()],
      totals: [{ goalId: 'goal-1', total: '350' }],
    });

    await expect(
      service.addContribution('goal-1', WORKSPACE_ID, USER_ID, { amount: -1000 }),
    ).rejects.toThrow(ConflictException);
    // The row is written inside the transaction the refusal rolls back (#1811); nothing is recorded.
    expect(auditService.createEvent).not.toHaveBeenCalled();
  });

  it('takes out everything that was saved, down to zero', async () => {
    const { service, contributionRepository } = createService({
      goals: [goal()],
      totals: [{ goalId: 'goal-1', total: '350' }],
    });

    await service.addContribution('goal-1', WORKSPACE_ID, USER_ID, { amount: -350 });

    expect(contributionRepository.save).toHaveBeenCalled();
  });

  it('hides a deleted goal instead of erasing its history', async () => {
    const { service, goalRepository } = createService({ goals: [goal()] });

    await service.remove('goal-1', WORKSPACE_ID, USER_ID);

    expect(goalRepository.softRemove).toHaveBeenCalled();
  });

  it('refuses to touch a goal that belongs to another workspace', async () => {
    const { service, goalRepository } = createService({ goals: [] });
    goalRepository.findOne.mockResolvedValue(null);

    await expect(service.findOne('goal-1', WORKSPACE_ID)).rejects.toThrow(NotFoundException);
    await expect(
      service.addContribution('goal-1', WORKSPACE_ID, USER_ID, { amount: 100 }),
    ).rejects.toThrow(NotFoundException);
    expect(goalRepository.findOne).toHaveBeenCalledWith({
      where: { id: 'goal-1', workspaceId: WORKSPACE_ID },
    });
  });

  it('leaves fields the update did not mention alone', async () => {
    const { service, goalRepository } = createService({
      goals: [goal({ name: 'Отпуск', targetDate: '2026-12-31' })],
      totals: [{ goalId: 'goal-1', total: '0' }],
    });

    await service.update('goal-1', WORKSPACE_ID, USER_ID, { targetAmount: 5000 });

    expect(goalRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Отпуск', targetAmount: 5000, targetDate: '2026-12-31' }),
    );
  });

  describe('the currency', () => {
    it('cannot change while contributions would be read in the new one', async () => {
      const { service, goalRepository } = createService({
        goals: [goal()],
        contributions: [contribution(100)],
      });

      await expect(
        service.update('goal-1', WORKSPACE_ID, USER_ID, { currency: 'EUR' }),
      ).rejects.toMatchObject({ response: { code: 'GOAL_CURRENCY_HAS_CONTRIBUTIONS' } });
      expect(goalRepository.save).not.toHaveBeenCalled();
    });

    it('says why when only contributions the page does not list hold it', async () => {
      const { service, contributionRepository } = createService({ goals: [goal()] });
      // One exists, but none of a counted row: its statement is in the trash.
      vi.mocked(contributionRepository.exists).mockResolvedValueOnce(true).mockResolvedValueOnce(false);

      await expect(
        service.update('goal-1', WORKSPACE_ID, USER_ID, { currency: 'EUR' }),
      ).rejects.toMatchObject({ response: { code: 'GOAL_CURRENCY_HAS_HIDDEN_CONTRIBUTIONS' } });
    });

    it('can be sent unchanged, or changed while there are none', async () => {
      const kept = createService({ goals: [goal()], contributions: [contribution(100)] });
      const empty = createService({ goals: [goal()] });

      await kept.service.update('goal-1', WORKSPACE_ID, USER_ID, { currency: 'KZT' });
      await empty.service.update('goal-1', WORKSPACE_ID, USER_ID, { currency: 'EUR' });

      expect(empty.goalRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ currency: 'EUR' }),
      );
    });
  });

  describe('following an account', () => {
    const shared = { id: 'wallet-1', workspaceId: WORKSPACE_ID, isActive: true, ownerMemberId: null };

    it('stores the account a new goal follows once it is one the person may link', async () => {
      const { service, goalRepository } = createService({ wallets: [shared] });

      await service.create(WORKSPACE_ID, USER_ID, { name: 'Lisbon', targetAmount: 500, walletId: 'wallet-1' });

      expect(goalRepository.create).toHaveBeenCalledWith(expect.objectContaining({ walletId: 'wallet-1' }));
    });

    it("refuses another member's own account, an archived one and one it cannot find", async () => {
      const { service, goalRepository } = createService({
        wallets: [
          { ...shared, id: 'theirs', ownerMemberId: 'member-2' },
          { ...shared, id: 'archived', isActive: false },
        ],
      });

      for (const walletId of ['theirs', 'archived', 'elsewhere']) {
        await expect(
          service.create(WORKSPACE_ID, USER_ID, { name: 'Lisbon', targetAmount: 500, walletId }, 'member-1'),
        ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'GOAL_ACCOUNT_UNAVAILABLE' }) });
      }
      expect(goalRepository.save).not.toHaveBeenCalled();
    });

    it('lets the owner link their own account', async () => {
      const { service, goalRepository } = createService({
        wallets: [{ ...shared, ownerMemberId: 'member-1' }],
      });

      await service.create(WORKSPACE_ID, USER_ID, { name: 'Lisbon', targetAmount: 500, walletId: 'wallet-1' }, 'member-1');

      expect(goalRepository.save).toHaveBeenCalled();
    });

    it('does not re-check an account the update leaves as it was', async () => {
      const { service, walletRepository, goalRepository } = createService({
        goals: [goal({ walletId: 'theirs' })],
        wallets: [{ ...shared, id: 'theirs', ownerMemberId: 'member-2' }],
      });

      await service.update('goal-1', WORKSPACE_ID, USER_ID, { name: 'Renamed', walletId: 'theirs' }, 'member-1');

      expect(walletRepository.findOne).not.toHaveBeenCalled();
      expect(goalRepository.save).toHaveBeenCalledWith(expect.objectContaining({ name: 'Renamed', walletId: 'theirs' }));
    });

    it('stops following when the update sends null', async () => {
      const { service, goalRepository } = createService({ goals: [goal({ walletId: 'wallet-1' })] });

      await service.update('goal-1', WORKSPACE_ID, USER_ID, { walletId: null });

      expect(goalRepository.save).toHaveBeenCalledWith(expect.objectContaining({ walletId: null }));
    });

    it('refuses a contribution while the goal follows an active account', async () => {
      const { service, contributionRepository } = createService({
        goals: [goal({ walletId: 'wallet-1' })],
        wallets: [shared],
      });

      await expect(
        service.addContribution('goal-1', WORKSPACE_ID, USER_ID, { amount: 100 }),
      ).rejects.toMatchObject({ status: 409 });
      expect(contributionRepository.save).not.toHaveBeenCalled();
    });

    it('takes contributions again once the followed account is archived', async () => {
      const { service, contributionRepository } = createService({
        goals: [goal({ walletId: 'wallet-1' })],
        wallets: [{ ...shared, isActive: false }],
      });

      await service.addContribution('goal-1', WORKSPACE_ID, USER_ID, { amount: 100 });

      expect(contributionRepository.save).toHaveBeenCalled();
    });
  });

  describe('audit trail', () => {
    it('records a created goal in its workspace', async () => {
      const { service, goalRepository, auditService } = createService({});
      goalRepository.save.mockImplementation(async (data: Goal) => ({ ...data, id: 'goal-new' }));

      await service.create(WORKSPACE_ID, USER_ID, { name: 'Lisbon', targetAmount: 5000 });

      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: WORKSPACE_ID,
          actorId: USER_ID,
          entityType: EntityType.GOAL,
          entityId: 'goal-new',
          action: AuditAction.CREATE,
        }),
      );
    });

    it('records an update with the old and new values', async () => {
      const { service, auditService } = createService({ goals: [goal({ targetAmount: '1000.00' as any })] });

      await service.update('goal-1', WORKSPACE_ID, USER_ID, { targetAmount: 5000 });

      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: WORKSPACE_ID,
          entityType: EntityType.GOAL,
          entityId: 'goal-1',
          action: AuditAction.UPDATE,
          diff: {
            before: expect.objectContaining({ targetAmount: 1000 }),
            after: expect.objectContaining({ targetAmount: 5000 }),
          },
        }),
      );
    });

    it('records the deletion', async () => {
      const { service, auditService } = createService({ goals: [goal()] });

      await service.remove('goal-1', WORKSPACE_ID, USER_ID);

      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: WORKSPACE_ID,
          entityType: EntityType.GOAL,
          entityId: 'goal-1',
          action: AuditAction.DELETE,
        }),
      );
    });

    it('records a contribution as a change to its goal', async () => {
      const { service, contributionRepository, auditService } = createService({
        goals: [goal({ name: 'Lisbon', currency: 'EUR' })],
      });
      contributionRepository.save.mockImplementation(async (data: GoalContribution) => ({
        ...data,
        id: 'contribution-new',
      }));

      await service.addContribution('goal-1', WORKSPACE_ID, USER_ID, { amount: 250 });

      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: WORKSPACE_ID,
          actorId: USER_ID,
          entityType: EntityType.GOAL,
          entityId: 'goal-1',
          action: AuditAction.UPDATE,
          description: 'Added contribution of 250 EUR to goal "Lisbon"',
          meta: expect.objectContaining({
            contribution: expect.objectContaining({ id: 'contribution-new', amount: 250 }),
          }),
        }),
      );
    });

    it('records a removed contribution as a change to its goal', async () => {
      const { service, auditService, contributionRepository } = createService({
        goals: [goal()],
        contributions: [contribution(300)],
        totals: [{ goalId: 'goal-1', total: '300' }],
      });

      await service.removeContribution('goal-1', 'contribution-300', WORKSPACE_ID, USER_ID);

      expect(contributionRepository.delete).toHaveBeenCalledWith({
        id: 'contribution-300',
        workspaceId: WORKSPACE_ID,
      });

      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: WORKSPACE_ID,
          entityType: EntityType.GOAL,
          entityId: 'goal-1',
          action: AuditAction.UPDATE,
          meta: expect.objectContaining({
            contribution: expect.objectContaining({ id: 'contribution-300', amount: 300 }),
          }),
        }),
      );
    });

    it('keeps a deposit that a withdrawal since took money out of (#1811)', async () => {
      const deposit = contribution(300);
      const { service, auditService } = createService({
        goals: [goal()],
        contributions: [deposit, contribution(-200, { id: 'contribution-out' })],
        totals: [{ goalId: 'goal-1', total: '100' }],
      });

      await expect(
        service.removeContribution('goal-1', deposit.id, WORKSPACE_ID, USER_ID),
      ).rejects.toThrow(ConflictException);
      expect(auditService.createEvent).not.toHaveBeenCalled();
    });

    it('does not fail the change when the audit write fails', async () => {
      const { service, goalRepository, auditService } = createService({ goals: [goal()] });
      auditService.createEvent.mockRejectedValue(new Error('audit down'));

      await expect(service.remove('goal-1', WORKSPACE_ID, USER_ID)).resolves.toBeUndefined();
      expect(goalRepository.softRemove).toHaveBeenCalled();
    });
  });
});

describe('GoalsService marking a goal done', () => {
  it('marks a goal done, keeps the first day on a repeat, and reopens it', async () => {
    const open = goal();
    const { service, auditService } = createService({ goals: [open] });

    const done = await service.update('goal-1', WORKSPACE_ID, USER_ID, { completed: true });
    const first = done.completedAt;
    expect(first).toBeInstanceOf(Date);
    expect(auditService.createEvent).toHaveBeenLastCalledWith(
      expect.objectContaining({
        diff: { before: expect.objectContaining({ completedAt: null }), after: expect.objectContaining({ completedAt: first }) },
      }),
    );

    const again = await service.update('goal-1', WORKSPACE_ID, USER_ID, { completed: true });
    expect(again.completedAt).toBe(first);

    const reopened = await service.update('goal-1', WORKSPACE_ID, USER_ID, { completed: false });
    expect(reopened.completedAt).toBeNull();
  });

  it('leaves the mark alone when an edit does not mention it', async () => {
    const completedAt = new Date('2026-11-02T08:00:00.000Z');
    const { service } = createService({ goals: [goal({ completedAt })] });

    const result = await service.update('goal-1', WORKSPACE_ID, USER_ID, { name: 'Новое имя', completed: null });

    expect(result.completedAt).toBe(completedAt);
  });

  it("shows a goal marked done in the month as done, leaves out one done before, and one done after as open", async () => {
    const doneInFebruary = new Date('2026-02-20T10:00:00.000Z');
    const { service } = createService({
      goals: [
        goal({ id: 'goal-1', completedAt: new Date('2026-01-20T10:00:00.000Z') }),
        goal({ id: 'goal-2', completedAt: doneInFebruary }),
        goal({ id: 'goal-3', completedAt: new Date('2026-03-01T10:00:00.000Z') }),
        goal({ id: 'goal-4', completedAt: null }),
      ],
      monthlyTotals: [
        { goalId: 'goal-1', total: '100' },
        { goalId: 'goal-2', total: '100' },
        { goalId: 'goal-3', total: '100' },
        { goalId: 'goal-4', total: '100' },
      ],
    });

    const results = await service.findAll(WORKSPACE_ID, '2026-02');

    expect(results.map(item => [item.id, item.completedAt])).toEqual([
      ['goal-2', doneInFebruary],
      ['goal-3', null],
      ['goal-4', null],
    ]);
  });

  it("reads the mark on the workspace's own calendar, not the server's", async () => {
    // 21:00 UTC on 28 February is already 1 March in Almaty (UTC+5): done in March, open in February.
    const completedAt = new Date('2026-02-28T21:00:00.000Z');
    const { service, goalRepository } = createService({
      goals: [goal({ completedAt })],
      monthlyTotals: [{ goalId: 'goal-1', total: '100' }],
    });
    goalRepository.manager.getRepository = () => ({
      findOne: async () => ({ settings: { timeZone: 'Asia/Almaty' }, owner: null }),
    });

    const results = await service.findAll(WORKSPACE_ID, '2026-02');

    expect(results.map(item => [item.id, item.completedAt])).toEqual([['goal-1', null]]);
  });

  it('shows a goal marked done on the first day of the month as done in that month', async () => {
    // 20:00 UTC on 28 February is 1 March in Almaty: March keeps it, marked done.
    const completedAt = new Date('2026-02-28T20:00:00.000Z');
    const { service, goalRepository } = createService({
      goals: [goal({ completedAt })],
      monthlyTotals: [{ goalId: 'goal-1', total: '100' }],
    });
    goalRepository.manager.getRepository = () => ({
      findOne: async () => ({ settings: { timeZone: 'Asia/Almaty' }, owner: null }),
    });

    const results = await service.findAll(WORKSPACE_ID, '2026-03');

    expect(results.map(item => [item.id, item.completedAt])).toEqual([['goal-1', completedAt]]);
  });

  it('keeps goals marked done in the whole list, with the day they were marked', async () => {
    const completedAt = new Date('2026-02-20T10:00:00.000Z');
    const { service } = createService({ goals: [goal({ completedAt }), goal({ id: 'goal-2' })] });

    const results = await service.findAll(WORKSPACE_ID);

    expect(results.map(item => item.completedAt)).toEqual([completedAt, null]);
  });
});

