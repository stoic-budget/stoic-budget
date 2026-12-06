import { DashboardService } from '@/modules/dashboard/dashboard.service';

type Point = { date: string; income: number; expense: number };
const point = (date: string): Point => ({ date, income: 0, expense: 700 });

/** The weeks forecast after `lastWeek`, from two weeks of history. */
const weeksAfter = (lastWeek: string, count: number): string[] => {
  const service = Object.create(DashboardService.prototype) as {
    forecastWeekly(history: Point[], trend: Point[], weeks: number): Point[];
  };
  return service
    .forecastWeekly([point('2026-11-02'), point('2026-11-09')], [point(lastWeek)], count)
    .map(week => week.date);
};

describe('weekly forecast across a year end', () => {
  it.each(['UTC', 'America/New_York', 'Pacific/Auckland'])('keeps week 53 of 2026 in %s', zone => {
    const before = process.env.TZ;
    process.env.TZ = zone;
    try {
      expect(weeksAfter('2026-52', 2)).toEqual(['2026-53', '2027-01']);
      expect(weeksAfter('2025-52', 1)).toEqual(['2026-01']);
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
});
