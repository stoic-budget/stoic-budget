import { checkDatesInPeriod } from '@/modules/parsing/helpers/statement-checks.helper';
import { ExcelParser } from '@/modules/parsing/parsers/excel.parser';
import { advancePastDue } from '@/modules/subscriptions/missed-charge';
import { SubscriptionsService } from '@/modules/subscriptions/subscriptions.service';
import { anchorOf } from '@/modules/dashboard/dashboard-window.util';
import { DashboardService } from '@/modules/dashboard/dashboard.service';

/**
 * A day read from a file, a query or a column is the day it names on a server in any zone: west of
 * Greenwich a UTC midnight is the day before, east of it a local midnight is.
 */
describe.each(['America/New_York', 'Pacific/Kiritimati'])('days on a server in %s', zone => {
  const before = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = zone;
  });
  afterAll(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });

  it('reads a date-only query as that day at local midnight', () => {
    expect(anchorOf('2026-07-01')).toEqual(new Date(2026, 6, 1));
  });

  it('buckets the weeks of a window by their own ISO week', () => {
    const service = Object.create(DashboardService.prototype) as {
      buildWeeklyBuckets(since: Date, end: Date): string[];
    };

    expect(service.buildWeeklyBuckets(new Date(2026, 0, 27), new Date(2026, 1, 9))).toEqual([
      '2026-05',
      '2026-06',
      '2026-07',
    ]);
  });

  it('names the failed row by its own day', () => {
    const period = { from: new Date(2025, 0, 1), to: new Date(2025, 0, 31) };
    const rows = [{ transactionDate: new Date(2026, 1, 4) }] as never;

    expect(checkDatesInPeriod(rows, period)).toMatchObject({ detail: { date: '2026-02-04' } });
  });

  it('reads an Excel serial as the local day it counts', () => {
    const parser = Object.create(ExcelParser.prototype) as {
      normalizeCellDate(value: unknown): Date | null;
    };

    // 46037 is 15 January 2026.
    expect(parser.normalizeCellDate(46037)).toEqual(new Date(2026, 0, 15));
  });

  it('steps a past-due subscription from the column day', async () => {
    const subscription = {
      frequency: 'monthly',
      billingDay: null,
      riskStatus: 'none',
      nextChargeDate: '2026-11-10',
    } as never;
    const charges = { manager: { query: async () => [] } } as never;

    await advancePastDue(subscription, charges);

    expect((subscription as { nextChargeDate: Date }).nextChargeDate).toEqual(new Date(2026, 11, 10));
  });

  it('moves the next charge past a payment by the day, not the UTC instant', () => {
    const service = Object.create(SubscriptionsService.prototype) as {
      advancePastCharge(subscription: object, day: string): void;
    };
    const subscription = {
      frequency: 'monthly',
      billingDay: null,
      riskStatus: 'none',
      lastChargeDate: '2026-09-04',
      nextChargeDate: '2026-10-03',
    };

    service.advancePastCharge(subscription, '2026-10-04');

    expect(subscription).toMatchObject({ lastChargeDate: '2026-10-04', nextChargeDate: '2026-11-04' });
  });
});
