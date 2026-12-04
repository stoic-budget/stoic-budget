import { BudgetPeriodType } from '@/entities/budget.entity';
import { BudgetsService } from '@/modules/budgets/budgets.service';
import { pinZone } from '../../pin-zone';

describe.each(['America/New_York', 'UTC', 'Europe/Berlin'])('nightly alert reset in %s', zone => {
  pinZone(zone);
  afterEach(() => vi.useRealTimers());

  const run = async (today: Date) => {
    vi.useFakeTimers();
    vi.setSystemTime(today);
    const budget = {
      workspaceId: 'ws-1',
      periodType: BudgetPeriodType.MONTHLY,
      // A `date` column arrives as text.
      currentPeriodStart: '2026-11-01' as unknown as Date,
      alertAt80Sent: true,
      alertAt100Sent: true,
    };
    const repository = { find: vi.fn(async () => [budget]), save: vi.fn() };
    const service = Object.assign(Object.create(BudgetsService.prototype), {
      budgetRepository: repository,
      logger: { log: vi.fn() },
    }) as BudgetsService;
    await service.resetPeriodAlertFlags();
    return { budget, repository };
  };

  it('keeps the flags within the period', async () => {
    const { budget, repository } = await run(new Date(2026, 10, 15));

    expect(repository.save).not.toHaveBeenCalled();
    expect(budget.alertAt80Sent).toBe(true);
  });

  it('clears them in the next one', async () => {
    const { budget } = await run(new Date(2026, 11, 2));

    expect(budget.alertAt80Sent).toBe(false);
    expect(budget.alertAt100Sent).toBe(false);
  });
});
