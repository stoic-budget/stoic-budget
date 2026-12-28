import { InsightSeverity } from '@/entities/insight.entity';
import { TelegramScheduler } from '@/modules/telegram/telegram.scheduler';

function createUserRepoMock(users: unknown[]) {
  return { find: vi.fn(async () => users) } as any;
}

describe('TelegramScheduler.pushInsightDigests', () => {
  const row = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    severity: InsightSeverity.WARN,
    data: { count: 2 },
    ...extra,
  });
  const build = (stored: ReturnType<typeof row>[], users = [{ id: 'user-1', workspaceId: 'ws-1' }]) => {
    const telegramService = {
      pushInsightDigest: vi.fn(async (_user: unknown, insights: unknown[]) => insights),
      // The bot's workspace, where the user picked German in the app.
      linkedMembership: vi.fn(async (u: any) =>
        u.workspaceId ? { workspaceId: u.workspaceId, member: { locale: 'de' } } : null,
      ),
    };
    const insightsService = { refresh: vi.fn(async () => ({ newInsights: [] })) };
    const insights = {
      find: vi.fn(async (_query: any) => stored),
      update: vi.fn(async (id: string, patch: { data: Record<string, unknown> }) => {
        Object.assign(stored.find(item => item.id === id) as object, patch);
      }),
    };
    const scheduler = new TelegramScheduler(
      telegramService as never,
      insightsService as never,
      createUserRepoMock(users),
      {} as never,
      {} as never,
      insights as never,
    );
    return { scheduler, telegramService, insightsService, insights };
  };

  it('pushes a warning raised before the cron ran, once', async () => {
    // Created when the Advice page was opened: the cron's own refresh finds nothing new.
    const { scheduler, telegramService, insightsService, insights } = build([row('i-1')]);

    await scheduler.pushInsightDigests();
    await scheduler.pushInsightDigests();

    expect(telegramService.pushInsightDigest).toHaveBeenCalledTimes(1);
    // The insights and the digest header in that language, from one membership lookup.
    expect(insightsService.refresh).toHaveBeenCalledWith('user-1', 'ws-1', { locale: 'de' });
    expect(telegramService.pushInsightDigest).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'de');
    expect(telegramService.linkedMembership).toHaveBeenCalledTimes(2);
    expect(insights.find.mock.calls[0][0].where).toMatchObject({
      userId: 'user-1',
      workspaceId: 'ws-1',
      isDismissed: false,
    });
    expect(insights.update).toHaveBeenCalledWith('i-1', {
      data: { count: 2, telegramSentAt: expect.any(String) },
    });
  });

  it('leaves a warning that did not go out for the next run', async () => {
    const { scheduler, telegramService, insights } = build([row('i-1')]);
    telegramService.pushInsightDigest.mockResolvedValue([]);

    await scheduler.pushInsightDigests();

    expect(insights.update).not.toHaveBeenCalled();
  });

  it('skips users with no workspace, and keeps going after one fails', async () => {
    const { scheduler, insightsService } = build(
      [],
      [
        { id: 'user-0', workspaceId: null as never },
        { id: 'user-1', workspaceId: 'ws-1' },
        { id: 'user-2', workspaceId: 'ws-2' },
      ],
    );
    insightsService.refresh.mockRejectedValueOnce(new Error('boom'));

    await scheduler.pushInsightDigests();

    expect(insightsService.refresh).toHaveBeenCalledTimes(2);
  });
});

describe('TelegramScheduler scheduled reports', () => {
  const build = () => {
    const telegramService = {
      sendReport: vi.fn(async () => ({ status: 'sent' })),
      resolveWorkspaceId: vi.fn(async () => 'workspace-1'),
    } as any;
    const reportRepository = { findOne: vi.fn(async (): Promise<unknown> => null) };
    const scheduler = new TelegramScheduler(
      telegramService,
      {} as any,
      createUserRepoMock([{ id: 'user-1', telegramChatId: 'chat-1' }]),
      { createEvent: vi.fn(async () => undefined) } as any,
      reportRepository as any,
    );
    return { scheduler, telegramService, reportRepository };
  };

  afterEach(() => vi.useRealTimers());

  it('sends the month that ended on the 1st', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-01T09:00:00Z'));
    const { scheduler, telegramService } = build();

    await scheduler.sendMonthlyReports();

    expect(telegramService.sendReport).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ year: 2026, month: 12 }),
      'workspace-1',
    );
  });

  it('sends the day that ended at 8 in the morning', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T08:00:00Z'));
    const { scheduler, telegramService } = build();

    await scheduler.sendDailyReports();

    expect(telegramService.sendReport).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ date: '2026-11-30' }),
      'workspace-1',
    );
  });

  it('skips a period already delivered after it ended, so a restart does not send it twice', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T09:00:00Z'));
    const { scheduler, telegramService, reportRepository } = build();
    reportRepository.findOne.mockResolvedValue({ status: 'sent', sentAt: new Date('2026-12-01T08:00:30Z') });

    await scheduler.sendMonthlyReports();
    await scheduler.sendDailyReports();

    expect(telegramService.sendReport).not.toHaveBeenCalled();
  });

  it('still sends the period when the only delivery was asked for before it ended', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T09:00:00Z'));
    const { scheduler, telegramService, reportRepository } = build();
    // `/report` on 15 November: a partial month, not the report of November.
    reportRepository.findOne.mockResolvedValue({ status: 'sent', sentAt: new Date('2026-11-15T10:00:00Z') });

    await scheduler.sendMonthlyReports();

    expect(telegramService.sendReport).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ year: 2026, month: 11 }),
      'workspace-1',
    );
  });
});
