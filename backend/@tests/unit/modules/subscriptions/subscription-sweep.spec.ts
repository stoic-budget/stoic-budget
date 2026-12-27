import { CronExpression } from '@nestjs/schedule';
import { resetWorkspaceZoneCache } from '@/common/utils/workspace-time-zone.util';
import { chargeDayReached } from '@/modules/subscriptions/subscription-sweep';
import { SubscriptionsService } from '@/modules/subscriptions/subscriptions.service';

/**
 * The daily job moves a subscription's next charge on only once its charge day is over on the
 * workspace's own calendar (#2104): on the day itself the charge is still to come, so the
 * calendar feed, the reminder and the forecast keep it on today.
 */
const CHARGE_DAY = '2026-12-26';
const due = { id: 'sub-1', workspaceId: 'ws-1', nextChargeDate: CHARGE_DAY };

/** A subscription repository holding `due`, whose workspace keeps its days in `timeZone`. */
const find = vi.fn(async (_options: { where: { nextChargeDate: { value: unknown } } }) => [due]);
const repoIn = (timeZone: string | null) =>
  ({
    find,
    manager: {
      getRepository: () => ({
        findOne: vi.fn(async () => ({ settings: timeZone ? { timeZone } : null, owner: null })),
      }),
    },
  }) as never;

const reachedAt = async (instant: string, timeZone: string | null) => {
  resetWorkspaceZoneCache();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(instant) });
  try {
    return await chargeDayReached(repoIn(timeZone));
  } finally {
    vi.useRealTimers();
  }
};

describe('chargeDayReached', () => {
  it('leaves a charge due today alone for the whole of its day', async () => {
    expect(await reachedAt(`${CHARGE_DAY}T06:00:00Z`, null)).toEqual([]);
    expect(await reachedAt(`${CHARGE_DAY}T23:59:00Z`, null)).toEqual([]);
  });

  it('takes it the day after', async () => {
    expect(await reachedAt('2026-12-27T00:00:00Z', null)).toEqual([due]);
  });

  it("judges the day on the workspace's calendar, not the server's", async () => {
    // 06:00 UTC on the 27th is still 22:00 on the 26th in Los Angeles, already the 27th in Berlin.
    expect(await reachedAt('2026-12-27T06:00:00Z', 'America/Los_Angeles')).toEqual([]);
    expect(await reachedAt('2026-12-27T06:00:00Z', 'Europe/Berlin')).toEqual([due]);
    // 23:30 UTC on the 26th is already the 27th in Berlin.
    expect(await reachedAt(`${CHARGE_DAY}T23:30:00Z`, 'Europe/Berlin')).toEqual([due]);
  });

  it('asks the database only for charges up to the UTC day, the latest any zone can have over', async () => {
    find.mockClear();
    await reachedAt('2026-12-27T06:00:00Z', null);
    expect(find.mock.calls[0][0].where.nextChargeDate.value).toBe('2026-12-27');
  });
});

describe('the job that moves charge dates on', () => {
  it('runs every hour, so a day that ends at any zone midnight moves within the hour', () => {
    const options = Reflect.getMetadata(
      'SCHEDULE_CRON_OPTIONS',
      SubscriptionsService.prototype.updatePastDueNextDates,
    );
    expect(options.cronTime).toBe(CronExpression.EVERY_HOUR);
  });
});
