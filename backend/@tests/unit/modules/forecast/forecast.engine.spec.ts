import {
  addDays,
  computeForecast,
  sameParty,
  detectRecurringIncome,
  type ForecastEvent,
  projectIncome,
} from '@/modules/forecast/forecast.engine';

const today = '2026-10-01';
const event = (date: string, amount: number, extra: Partial<ForecastEvent> = {}): ForecastEvent => ({
  date,
  amount,
  label: extra.label ?? (amount > 0 ? 'Pay' : 'Bill'),
  kind: extra.kind ?? (amount > 0 ? 'income' : 'payable'),
  sourceId: extra.sourceId ?? `${date}:${amount}`,
  ...extra,
});

describe('computeForecast', () => {
  it('drains the balance by committed items and the everyday average, and finds the low point', () => {
    const result = computeForecast({
      today,
      horizonDays: 10,
      openingBalance: 1000,
      events: [event('2026-10-03', -400), event('2026-10-08', 900)],
      everydayMonthly: 304.375, // 10 a day
    });

    expect(result.days).toHaveLength(10);
    expect(result.days[0].balance).toBe(990);
    expect(result.days[2]).toMatchObject({ date: '2026-10-03', outflow: 400, balance: 570 });
    expect(result.lowestBalance).toBe(530);
    expect(result.lowestBalanceDate).toBe('2026-10-07');
    expect(result.days[7]).toMatchObject({ inflow: 900, balance: 1420 });
    expect(result.closingBalance).toBe(1400);
    expect(result.totalOutflow).toBe(400);
    expect(result.totalInflow).toBe(900);
    expect(result.shortfallDate).toBeNull();
  });

  it('names the first day the balance goes negative', () => {
    const result = computeForecast({
      today,
      horizonDays: 5,
      openingBalance: 100,
      events: [event('2026-10-02', -80), event('2026-10-04', -50)],
      everydayMonthly: 0,
    });
    expect(result.shortfallDate).toBe('2026-10-04');
    expect(result.lowestBalance).toBe(-30);
  });

  it('keeps safe-to-spend to committed items until the next payday and never below zero', () => {
    const result = computeForecast({
      today,
      horizonDays: 30,
      openingBalance: 500,
      events: [event('2026-10-05', -200), event('2026-10-10', 2000), event('2026-10-12', -900)],
      everydayMonthly: 3000, // would eat everything, must not count
    });
    expect(result.safeToSpend).toEqual({
      amount: 300,
      untilDate: '2026-10-09',
      nextIncomeDate: '2026-10-10',
    });

    const broke = computeForecast({
      today,
      horizonDays: 30,
      openingBalance: 100,
      events: [event('2026-10-05', -200), event('2026-10-10', 2000)],
      everydayMonthly: 0,
    });
    expect(broke.safeToSpend.amount).toBe(0);
  });

  it('applies a scenario: dropped sources, income down, costs up, a one-off repair', () => {
    const result = computeForecast({
      today,
      horizonDays: 20,
      openingBalance: 1000,
      events: [
        event('2026-10-02', -100, { sourceId: 'netflix', kind: 'subscription' }),
        event('2026-10-03', -100, { sourceId: 'rent' }),
        event('2026-10-10', 1000, { sourceId: 'salary' }),
      ],
      everydayMonthly: 0,
      scenario: {
        exclude: ['netflix'],
        incomeFactor: 0.8,
        expenseFactor: 1.5,
        extraEvents: [{ date: '2026-10-15', label: 'Car repair', amount: -300 }],
      },
    });
    expect(result.events.map(item => [item.sourceId, item.amount])).toEqual([
      ['rent', -150],
      ['salary', 800],
      ['scenario:0', -450],
    ]);
    expect(result.closingBalance).toBe(1200);
  });

  it('reads the runway off the projected balance, the same line the chart draws', () => {
    // 12,000 falling by ~4,000 a month: everyday spending only, nothing scheduled.
    const burning = computeForecast({
      today,
      horizonDays: 90,
      openingBalance: 12000,
      events: [],
      everydayMonthly: 4000,
    });
    expect(burning.runwayMonths).toBe(3);

    const growing = computeForecast({
      today,
      horizonDays: 90,
      openingBalance: 12000,
      events: [],
      everydayMonthly: 1000,
      irregularIncomeMonthly: 1500,
    });
    expect(growing.runwayMonths).toBeNull();
    // The change that explains "growing" is the one over the span the runway reads.
    expect(growing.runwayDays).toBe(365);
    expect(growing.runwayChange).toBeGreaterThan(0);
  });

  it('reads no runway left, not a growing balance, when the money is already gone and still falling', () => {
    const empty = computeForecast({
      today,
      horizonDays: 90,
      openingBalance: 0,
      events: [],
      everydayMonthly: 20,
    });
    expect(empty.shortfallDate).toBe(today);
    expect(empty.runwayMonths).toBe(0);

    const overdrawnButRecovering = computeForecast({
      today,
      horizonDays: 90,
      openingBalance: -100,
      events: [],
      irregularIncomeMonthly: 500,
      everydayMonthly: 0,
    });
    expect(overdrawnButRecovering.runwayMonths).toBeNull();
  });

  it('reads one runway whatever the horizon, and a shorter horizon is the start of the same line', () => {
    const paydays = Array.from({ length: 12 }, (_, month) =>
      event(addMonths('2026-10-15', month), 2000, { sourceId: 'salary' }),
    );
    const input = {
      today,
      openingBalance: 20000,
      // A big bill in the first month must not halve the 30-day runway.
      events: [event('2026-10-10', -4000), ...paydays],
      everydayMonthly: 3000,
    };
    const [month, quarter, year] = [30, 90, 365].map(horizonDays =>
      computeForecast({ ...input, horizonDays }),
    );

    expect(month.runwayMonths).not.toBeNull();
    expect(quarter.runwayMonths).toBe(month.runwayMonths);
    expect(year.runwayMonths).toBe(month.runwayMonths);
    expect(month.days.map(day => day.balance)).toEqual(
      year.days.slice(0, 30).map(day => day.balance),
    );
  });

  it('names the first day of the year below zero whatever the horizon, and keeps the shortfall to it', () => {
    const input = {
      today: '2026-10-01',
      openingBalance: 2000,
      // One large bill in the fifth month; the year still ends higher.
      events: [event('2027-02-01', -5000)],
      everydayMonthly: 0,
      irregularIncomeMonthly: 500,
    };
    const [month, year] = [30, 365].map(horizonDays => computeForecast({ ...input, horizonDays }));

    expect(month.runwayMonths).toBeNull();
    expect(month.shortfallDate).toBeNull();
    expect(month.runwayShortfallDate).toBe('2027-02-01');
    expect(year.shortfallDate).toBe('2027-02-01');
    expect(year.runwayShortfallDate).toBe('2027-02-01');
  });

  it('names no day below zero for a year that has none', () => {
    const result = computeForecast({
      today,
      horizonDays: 30,
      openingBalance: 100,
      events: [event('2026-10-02', -100)],
      everydayMonthly: 0,
    });
    expect(result.runwayShortfallDate).toBeNull();
  });

  it('never calls a falling projection growing', () => {
    // Pay of 5,127 a month against bills and everyday spending of ~8,000: the line goes down.
    const result = computeForecast({
      today,
      horizonDays: 90,
      openingBalance: 93000,
      events: Array.from({ length: 12 }, (_, month) =>
        event(addMonths('2026-10-03', month), 5127),
      ),
      everydayMonthly: 7987.5,
    });
    expect(result.closingBalance).toBeLessThan(result.openingBalance);
    expect(result.runwayMonths).not.toBeNull();
    expect(result.runwayMonths).toBeGreaterThan(30);
  });
});

describe('everyday averages', () => {
  it('averages income beyond the paydays like spending, so the line leans neither way', () => {
    const result = computeForecast({
      today,
      horizonDays: 30,
      openingBalance: 1000,
      events: [],
      everydayMonthly: 3000,
      irregularIncomeMonthly: 3000,
    });
    expect(result.closingBalance).toBe(1000);
    expect(result.totalIrregularIncome).toBeCloseTo(result.totalEveryday, 2);
  });

  it('lets a dated bill stand in for its party in the spending average instead of adding to it', () => {
    const input = {
      today,
      horizonDays: 10,
      openingBalance: 5000,
      // Spending history: 100 a day, all of it tax.
      everydayMonthly: 3043.75,
      averagedParties: {
        expense: [{ party: 'Finanzamt Charlottenburg', monthly: 3043.75 }],
        income: [],
      },
      events: [
        event('2026-10-03', -500, { label: 'Finanzamt Charlottenburg', sourceId: 'tax' }),
      ],
    };
    const result = computeForecast(input);

    // The 500 bill covers five days of tax; the average resumes on day six.
    expect(result.days.slice(0, 5).map(day => day.everyday)).toEqual([0, 0, 0, 0, 0]);
    expect(result.days[5].everyday).toBe(100);
    expect(result.closingBalance).toBe(4000);

    // Unticking the bill takes the whole bill out; its share stays covered.
    const without = computeForecast({ ...input, scenario: { exclude: ['tax'] } });
    expect(without.closingBalance).toBe(4500);
  });

  it('lets an expected payment stand in for its client in the income average', () => {
    const result = computeForecast({
      today,
      horizonDays: 10,
      openingBalance: 0,
      events: [event('2026-10-05', 300, { label: 'Nimbus Analytics', kind: 'invoice' })],
      everydayMonthly: 0,
      irregularIncomeMonthly: 3043.75,
      averagedParties: { expense: [], income: [{ party: 'Nimbus', monthly: 3043.75 }] },
    });
    expect(result.days.slice(0, 4).map(day => day.irregularIncome)).toEqual([0, 0, 0, 100]);
    expect(result.closingBalance).toBe(1000);
  });

  it('matches party names by their leading words, ignoring case and accents', () => {
    expect(sameParty('WeWork', 'WeWork Kurfürstendamm')).toBe(true);
    expect(sameParty('FINANZAMT  charlottenburg', 'Finanzamt Charlottenburg')).toBe(true);
    expect(sameParty('Café Einstein', 'Cafe Einstein Stammhaus')).toBe(true);
    expect(sameParty('Work', 'WeWork')).toBe(false);
    expect(sameParty('', 'Anything')).toBe(false);
  });
});

describe('detectRecurringIncome', () => {
  it('finds a monthly salary and projects its paydays past today', () => {
    const rows = ['2026-06-25', '2026-07-25', '2026-08-25', '2026-09-25'].map(date => ({
      counterpartyName: 'ACME GmbH',
      amount: 3000,
      transactionDate: date,
    }));
    const [salary] = detectRecurringIncome(rows, today);
    expect(salary).toMatchObject({ label: 'ACME GmbH', amount: 3000, dayOfMonth: 25 });
    expect(salary.nextDate).toBe('2026-10-25');

    // Paid on the 25th, not every 31 days: no drift over the months.
    const paydays = projectIncome(salary, 'income:0', today, '2026-12-31');
    expect(paydays.map(item => item.date)).toEqual(['2026-10-25', '2026-11-25', '2026-12-25']);
  });

  it('keeps a payer of the last day on the last day after a short month (#1872)', () => {
    // Paid on the last day of each month: April's 30th is not a payday of the 30th.
    const payer = 'ACME GmbH';
    const rows = ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'].map(date => ({
      counterpartyName: payer,
      amount: 3000,
      transactionDate: date,
    }));
    const [salary] = detectRecurringIncome(rows, '2026-05-10');
    expect(salary.nextDate).toBe('2026-05-31');
    const paydays = projectIncome(salary, 'income:0', '2026-05-10', '2026-08-31');
    expect(paydays.map(item => item.date)).toEqual([
      '2026-05-31',
      '2026-06-30',
      '2026-07-31',
      '2026-08-31',
    ]);

    // Paid on the 30th: February's 28th does not move March to the 28th.
    const thirtieth = ['2025-12-30', '2026-01-30', '2026-02-28'].map(date => ({
      counterpartyName: payer,
      amount: 3000,
      transactionDate: date,
    }));
    expect(detectRecurringIncome(thirtieth, '2026-03-05')[0].nextDate).toBe('2026-03-30');

    // Moved from the 25th to the month's end: an older 25th does not pull it back.
    const moved = ['2026-01-25', '2026-02-25', '2026-03-25', '2026-04-30'].map(date => ({
      counterpartyName: payer,
      amount: 3000,
      transactionDate: date,
    }));
    expect(detectRecurringIncome(moved, '2026-05-02')[0].nextDate).toBe('2026-05-30');

    // The latest payday not cut short wins over an older one.
    const changed = ['2025-12-31', '2026-01-30', '2026-02-28'].map(date => ({
      counterpartyName: payer,
      amount: 3000,
      transactionDate: date,
    }));
    expect(detectRecurringIncome(changed, '2026-03-05')[0].nextDate).toBe('2026-03-30');
  });

  const nextPayDate = (dates: string[], today: string) =>
    detectRecurringIncome(
      dates.map(date => ({ counterpartyName: 'ACME GmbH', amount: 3000, transactionDate: date })),
      today,
    )[0].nextDate;

  // #1880: a payday on a Friday stands for the Saturday or Sunday after it.
  it.each([
    {
      why: 'paid on the 30th: Friday 27 February stands for Saturday the 28th',
      paydays: ['2025-12-30', '2026-01-30', '2026-02-27'],
      today: '2026-03-05',
      next: '2026-03-30',
    },
    {
      why: "paid on the month's last day: Friday 28 April stands for Sunday the 30th",
      paydays: ['2023-01-31', '2023-02-28', '2023-03-31', '2023-04-28'],
      today: '2023-05-05',
      next: '2023-05-31',
    },
    {
      why: 'paid on the 30th: a cut-short 28 February after Friday 28 January',
      paydays: ['2021-11-30', '2021-12-30', '2022-01-28', '2022-02-28'],
      today: '2022-03-05',
      next: '2022-03-30',
    },
    {
      why: 'paid on the 29th: a cut-short 28 February after Friday 27 January',
      paydays: ['2022-11-29', '2022-12-29', '2023-01-27', '2023-02-28'],
      today: '2023-03-05',
      next: '2023-03-29',
    },
    {
      why: 'paid on the 25th: Fridays 24 July and 23 October stand for a weekend 25th',
      paydays: ['2026-06-25', '2026-07-24', '2026-08-25', '2026-09-25', '2026-10-23'],
      today: '2026-10-28',
      next: '2026-11-25',
    },
  ])('reads a payday moved early for a weekend as the usual day ($why)', ({ paydays, today, next }) => {
    expect(nextPayDate(paydays, today)).toBe(next);
  });

  it('keeps a Friday payday as it is for a payer paid on weekends before', () => {
    // Paid on Saturday 25 July: the bank books on weekends, so Friday 23 October is the new day.
    expect(nextPayDate(['2026-07-25', '2026-08-25', '2026-09-25', '2026-10-23'], '2026-10-28')).toBe(
      '2026-11-23',
    );
  });

  it('reads a single Monday 31st among 30ths as paid late, not as a new day', () => {
    const paydays = (dates: string[], today: string, horizonEnd: string) => {
      const [salary] = detectRecurringIncome(
        dates.map(date => ({ counterpartyName: 'ACME GmbH', amount: 3000, transactionDate: date })),
        today,
      );
      return projectIncome(salary, 'income:0', today, horizonEnd).map(item => item.date);
    };
    // Monday 31 August stands for Sunday the 30th: 30 July and 30 June say the 30th.
    expect(
      paydays(['2026-06-30', '2026-07-30', '2026-08-31', '2026-09-30', '2026-10-30'], '2026-11-02', '2026-12-31'),
    ).toEqual(['2026-11-30', '2026-12-30']);
    // The same when the payday that says the 30th sits further back than the one before the Monday.
    expect(
      paydays(['2022-08-30', '2022-09-30', '2022-10-31', '2022-11-30', '2022-12-30'], '2023-01-03', '2023-03-31'),
    ).toEqual(['2023-01-30', '2023-02-28', '2023-03-30']);
    // With nothing older to say otherwise, a Monday 31st is a month-end payer's day.
    expect(nextPayDate(['2026-08-31', '2026-09-30', '2026-10-30', '2026-11-30'], '2026-12-05')).toBe(
      '2026-12-31',
    );
  });

  it('takes a Monday as paid late only when it alone raised the day of a payer not paid on weekends', () => {
    // Paid on Saturday 30 May: the bank books on weekends, so Monday 31 August is the new month-end day.
    expect(
      nextPayDate(['2026-05-30', '2026-06-30', '2026-07-30', '2026-08-31', '2026-09-30'], '2026-10-05'),
    ).toBe('2026-10-31');
    // Monday 30 May 2022 agrees with 30 June and raises nothing: the payer moved from the 31st to the 30th.
    expect(nextPayDate(['2022-03-31', '2022-04-29', '2022-05-30', '2022-06-30'], '2022-07-05')).toBe(
      '2022-07-30',
    );
  });

  it('stops at the first older payday on another day: the payer changed its day', () => {
    // 30 April after three 25ths: the older 31 December does not make it a month-end payer.
    expect(
      nextPayDate(['2025-12-31', '2026-01-25', '2026-02-25', '2026-03-25', '2026-04-30'], '2026-05-02'),
    ).toBe('2026-05-30');
    // The latest payday always counts, even on a Monday: Monday 30 November after 25ths is the new day.
    expect(nextPayDate(['2026-08-25', '2026-09-25', '2026-10-23', '2026-11-30'], '2026-12-03')).toBe(
      '2026-12-30',
    );
  });

  it('keeps a payer in another currency apart, in its own currency', () => {
    const paydays = ['2026-06-25', '2026-07-25', '2026-08-25', '2026-09-25'];
    const rows = [
      ...paydays.map(date => ({
        counterpartyName: 'ACME Employer',
        amount: 300_000,
        currency: 'KZT',
        transactionDate: date,
      })),
      // The same payer's bonus in EUR does not upset the KZT salary's amounts.
      { counterpartyName: 'ACME Employer', amount: 500, currency: 'EUR', transactionDate: '2026-09-10' },
    ];

    const found = detectRecurringIncome(rows, today);

    expect(found).toEqual([expect.objectContaining({ amount: 300_000, currency: 'KZT' })]);
  });

  it('ignores one-off deposits and irregular payers', () => {
    const rows = [
      { counterpartyName: 'Refund', amount: 50, transactionDate: '2026-09-01' },
      { counterpartyName: 'Client A', amount: 1000, transactionDate: '2026-05-01' },
      { counterpartyName: 'Client A', amount: 4000, transactionDate: '2026-06-20' },
      { counterpartyName: 'Client A', amount: 1000, transactionDate: '2026-09-15' },
    ];
    expect(detectRecurringIncome(rows, today)).toEqual([]);
  });

  const monthly = (name: string, dates: string[], amounts: number[] = []) =>
    dates.map((date, index) => ({
      counterpartyName: name,
      amount: amounts[index] ?? 3200,
      transactionDate: date,
    }));

  it('still expects a payday a day late, on today', () => {
    // Paid on the 30th; the September payday is a day late on 1 October.
    const [late] = detectRecurringIncome(
      monthly('Northwind', ['2026-06-30', '2026-07-30', '2026-08-30']),
      today,
    );
    expect(late.nextDate).toBe('2026-09-30');
    const [first, second] = projectIncome(late, 'income:0', today, '2026-11-30');
    expect(first).toMatchObject({ date: today, isOverdue: true });
    expect(second.date).toBe('2026-10-30');
  });

  it('skips a payday missed by more than the usual wobble', () => {
    const [skipped] = detectRecurringIncome(
      monthly('Northwind', ['2026-06-02', '2026-07-02', '2026-08-02']),
      '2026-10-04',
    );
    // September's is a month gone; October's (3rd) is a day late.
    expect(skipped.nextDate).toBe('2026-10-02');
  });

  it('stops projecting a payer silent for more than two paydays', () => {
    const rows = monthly('Old client', ['2026-04-01', '2026-05-01', '2026-06-01']);
    expect(detectRecurringIncome(rows, today)).toEqual([]);
  });

  it('expects what the latest paydays brought, so a raise shows', () => {
    const [raised] = detectRecurringIncome(
      monthly(
        'Helix',
        ['2026-04-04', '2026-05-04', '2026-06-04', '2026-07-04', '2026-08-04', '2026-09-04'],
        [1900, 1900, 1900, 2100, 2100, 2100],
      ),
      today,
    );
    expect(raised.amount).toBe(2100);
  });
});

function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const result = new Date(year, month - 1 + months, day);
  return `${result.getFullYear()}-${String(result.getMonth() + 1).padStart(2, '0')}-${String(result.getDate()).padStart(2, '0')}`;
}

describe('addDays', () => {
  it('crosses month and year ends in local time', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});
