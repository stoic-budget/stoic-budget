import { ReportScheduleCadence } from '@/entities/report-schedule.entity';
import { ReportSchedulesService } from '@/modules/reports/report-schedules.service';
import { rezonedRun } from '@/modules/reports/schedule-rezone';

const at = (iso: string) => new Date(iso);

describe('rezonedRun: a zone change keeps the period the stored run covers (#1394)', () => {
  it('keeps December when a monthly schedule moves east before 06:00 on the 1st', () => {
    // Stored for 06:00 UTC on 1 December; it is 03:00 UTC that morning, 04:00 in Berlin.
    expect(
      rezonedRun(at('2026-12-01T06:00:00Z'), 'UTC', 'Europe/Berlin', at('2026-12-01T03:00:00Z')),
    ).toEqual(at('2026-12-01T05:00:00Z'));
  });

  it('keeps January when a monthly schedule moves east late on the last day', () => {
    // 20:00 UTC on 31 December; 06:00 on 1 January in Tokyo is 21:00 UTC, still ahead.
    expect(
      rezonedRun(at('2027-01-01T06:00:00Z'), 'UTC', 'Asia/Tokyo', at('2026-12-31T20:00:00Z')),
    ).toEqual(at('2026-12-31T21:00:00Z'));
  });

  it('does not send a daily report twice when it moves west right after a send', () => {
    // Sent at 06:00 Berlin on the 14th; the stored run is the 15th. 06:00 New York on the 14th
    // would be ahead too and send the same day again: the 15th stays the 15th.
    expect(
      rezonedRun(
        at('2026-12-15T05:00:00Z'),
        'Europe/Berlin',
        'America/New_York',
        at('2026-12-14T05:30:00Z'),
      ),
    ).toEqual(at('2026-12-15T11:00:00Z'));
  });

  it('keeps a weekly run on Monday in the new zone', () => {
    // Monday 21 December, 06:00 UTC → 06:00 Monday in Tokyo, the evening before in UTC.
    const moved = rezonedRun(
      at('2026-12-21T06:00:00Z'),
      'UTC',
      'Asia/Tokyo',
      at('2026-12-18T12:00:00Z'),
    );
    expect(moved).toEqual(at('2026-12-20T21:00:00Z'));
    const service = new ReportSchedulesService({} as never, {} as never, {} as never, {} as never, {} as never);
    // The week it reports is the same one the UTC run would have reported.
    expect(service.resolvePeriod(ReportScheduleCadence.WEEKLY, moved as Date, 'Asia/Tokyo')).toEqual(
      service.resolvePeriod(ReportScheduleCadence.WEEKLY, at('2026-12-21T06:00:00Z'), 'UTC'),
    );
  });

  it('leaves a run that would land behind now to the hourly send', () => {
    // 05:30 UTC: 06:00 Berlin today (05:00 UTC) has passed, the stored 06:00 UTC run is next.
    expect(
      rezonedRun(at('2026-12-14T06:00:00Z'), 'UTC', 'Europe/Berlin', at('2026-12-14T05:30:00Z')),
    ).toBeNull();
  });
});

describe('ReportSchedulesService.rezone', () => {
  /** A table of one schedule whose update applies only where every criterion still holds. */
  function serviceOver(row: { id: string; userId: string; isActive: boolean; nextRunAt: Date }, read: Date) {
    const chain: Record<string, unknown> = {};
    for (const step of ['innerJoin', 'select', 'where', 'andWhere']) chain[step] = () => chain;
    chain.getMany = async () => [{ id: row.id, nextRunAt: read }];
    const scheduleRepository = {
      createQueryBuilder: () => chain,
      update: vi.fn(async (criteria: Record<string, unknown>, patch: { nextRunAt: Date }) => {
        const holds = Object.entries(criteria).every(([key, value]) => {
          const current = row[key as keyof typeof row];
          return value instanceof Date ? current instanceof Date && current.getTime() === value.getTime() : current === value;
        });
        if (holds) row.nextRunAt = patch.nextRunAt;
      }),
    };
    const userRepository = { findOne: async () => ({ id: row.userId, timeZone: 'Asia/Tokyo' }) };
    return new ReportSchedulesService(
      scheduleRepository as never,
      userRepository as never,
      {} as never,
      {} as never,
      {} as never,
    );
  }

  it('moves the run it read to 06:00 in the new zone on the same day', async () => {
    const row = { id: 's1', userId: 'u1', isActive: true, nextRunAt: at('2026-12-21T06:00:00Z') };
    await serviceOver(row, row.nextRunAt).rezone(
      { userId: 'u1', previousTimeZone: 'UTC' },
      at('2026-12-18T12:00:00Z'),
    );
    expect(row.nextRunAt).toEqual(at('2026-12-20T21:00:00Z'));
  });

  it('keeps a send that happened between reading the run and writing it', async () => {
    const read = at('2026-12-21T06:00:00Z');
    // The hourly send went first and booked the next week.
    const row = { id: 's1', userId: 'u1', isActive: true, nextRunAt: at('2026-12-28T06:00:00Z') };
    await serviceOver(row, read).rezone(
      { userId: 'u1', previousTimeZone: 'UTC' },
      at('2026-12-18T12:00:00Z'),
    );
    expect(row.nextRunAt).toEqual(at('2026-12-28T06:00:00Z'));
  });
});
