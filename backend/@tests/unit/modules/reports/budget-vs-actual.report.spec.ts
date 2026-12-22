import { BudgetPeriodType, BudgetRolloverMode } from '../../../../src/entities/budget.entity';
import { BudgetVsActualReport } from '../../../../src/modules/reports/budget-vs-actual.report';
import {
  categoryFamily,
  overlap,
  plannedForWindow,
} from '../../../../src/modules/reports/budget-variance.util';
import { renderTemplateLabels } from '../../../../src/modules/reports/report-template.translations';
import type { TemplateReportRow } from '../../../../src/modules/reports/report-template.types';

describe('budget window arithmetic', () => {
  // The dashboard's "Left in your budgets" plans the same way (one helper, plannedParts).
  it("gives the window each period's limit by the days of it the window holds", () => {
    const quarter = { from: '2026-01-01', to: '2026-03-31' };
    const limit = (limitAmount: number, periodType: BudgetPeriodType, extra = {}) => ({
      limitAmount,
      periodType,
      startsOn: null,
      endsOn: null,
      ...extra,
    });
    expect(plannedForWindow(limit(120, BudgetPeriodType.MONTHLY), quarter)).toBe(360);
    expect(plannedForWindow(limit(300, BudgetPeriodType.QUARTERLY), quarter)).toBe(300);
    // 90 of 365 days; 90 days of weeks of 12.
    expect(plannedForWindow(limit(1200, BudgetPeriodType.ANNUAL), quarter)).toBeCloseTo((1200 * 90) / 365);
    expect(plannedForWindow(limit(12, BudgetPeriodType.WEEKLY), quarter)).toBeCloseTo((12 * 90) / 7);
    // From 20 March: the whole of March's limit, as its card shows it.
    expect(
      plannedForWindow(limit(120, BudgetPeriodType.MONTHLY, { startsOn: '2026-03-20' }), quarter),
    ).toBe(120);
    // Until 10 January: the whole of January's.
    expect(
      plannedForWindow(limit(120, BudgetPeriodType.MONTHLY, { endsOn: '2026-01-10' }), quarter),
    ).toBe(120);
  });

  it('ends the walk at a window that runs to the last day of year 9999', () => {
    const monthly = { limitAmount: 1, periodType: BudgetPeriodType.MONTHLY, startsOn: null, endsOn: null };
    // 7,974 years of twelve months: dates past 9999 are not inside it.
    expect(plannedForWindow(monthly, { from: '2026-01-01', to: '9999-12-31' })).toBe(7974 * 12);
  });

  it('clips a window to a budget that starts or ends inside it', () => {
    const period = { from: '2026-01-01', to: '2026-12-31' };
    expect(overlap(period, { from: '2026-05-01', to: null })).toEqual({
      from: '2026-05-01',
      to: '2026-12-31',
    });
    expect(overlap(period, { from: null, to: '2025-12-31' })).toBeNull();
  });

  it('takes a category with every descendant, however deep', () => {
    const parentOf = new Map<string, string | null>([
      ['food', null],
      ['groceries', 'food'],
      ['organic', 'groceries'],
      ['rent', null],
    ]);
    expect(Array.from(categoryFamily('food', parentOf)).sort()).toEqual([
      'food',
      'groceries',
      'organic',
    ]);
  });
});

function row(overrides: Partial<TemplateReportRow>): TemplateReportRow {
  return {
    id: 'r',
    date: '2026-01-15',
    categoryKey: '',
    categoryName: 'X',
    groupName: 'X',
    counterparty: '',
    accountName: '',
    comment: '',
    tags: [],
    isIncome: false,
    amount: 0,
    originalAmount: 0,
    originalCurrency: 'EUR',
    ...overrides,
  };
}

function budget(overrides: Record<string, unknown>) {
  return {
    id: 'b',
    name: 'Budget',
    categoryId: 'food',
    category: { name: 'Food', parent: null },
    limitAmount: 100,
    currency: 'EUR',
    periodType: BudgetPeriodType.MONTHLY,
    rolloverMode: BudgetRolloverMode.NONE,
    startsOn: null,
    endsOn: null,
    goalId: null,
    goal: null,
    ...overrides,
  };
}

describe('BudgetVsActualReport', () => {
  const text = renderTemplateLabels('en');
  const categories = [
    { id: 'food', parentId: null },
    { id: 'groceries', parentId: 'food' },
    { id: 'rent', parentId: null },
  ];

  function build(
    budgets: unknown[],
    rows: TemplateReportRow[],
    dto: Record<string, unknown> = {},
    rate: (from: string) => number | null = () => 2,
  ) {
    const report = new BudgetVsActualReport(
      { find: vi.fn(async () => budgets) } as never,
      { find: vi.fn(async () => categories) } as never,
      { getRateOrNull: vi.fn(async (from: string) => rate(from)) } as never,
    );
    return report.build(
      'ws1',
      { templateId: 'budget-vs-actual', dateFrom: '2026-01-01', dateTo: '2026-03-31', format: 'csv', ...dto } as never,
      text,
      'subtitle',
      'EUR',
      rows,
    );
  }

  it('compares the plan over the period with spending in the category and its children', async () => {
    const { document } = await build(
      [budget({})],
      [
        row({ categoryKey: 'food', amount: 50 }),
        row({ categoryKey: 'groceries', amount: 200 }),
        // Income in the category is not spending.
        row({ categoryKey: 'food', amount: 999, isIncome: true }),
      ],
    );

    // 100 a month over three months; 250 spent; 50 left; 83% used.
    expect(document.sections[0].rows[0]).toEqual([
      '',
      'Food',
      'Budget',
      'Monthly',
      300,
      250,
      50,
      83,
    ]);
  });

 it('adds money covered from another budget in a month of the period, and only that month', async () => {
    const { document } = await build(
      [
        budget({
          periodMoves: [
            { id: 'm1', end: '2026-02-28', amount: 60, peerId: 'other' },
            // A month outside the report's period is not its plan.
            { id: 'm2', end: '2026-06-30', amount: 500, peerId: 'other' },
          ],
        }),
      ],
      [row({ categoryKey: 'food', amount: 250 })],
    );

    // 300 over three months plus the 60 moved in; 250 spent; 110 left; 69% used.
    expect(document.sections[0].rows[0]).toEqual(['', 'Food', 'Budget', 'Monthly', 360, 250, 110, 69]);
  });

  it('measures a budget that starts inside the period only from its start, plan and spending alike', async () => {
    const { document } = await build(
      [budget({ startsOn: '2026-03-01' })],
      [row({ categoryKey: 'food', date: '2026-01-10', amount: 70 }), row({ categoryKey: 'food', date: '2026-03-10', amount: 30 })],
    );

    const line = document.sections[0].rows[0];
    expect(line[3]).toBe('Monthly (2026-03-01 — 2026-03-31)');
    expect(line.slice(4, 6)).toEqual([100, 30]);
    // January's 70 is not under any budget, so it is listed outside them.
    expect(document.sections[1].rows).toEqual([['X', 'X', 70]]);
  });

  it('plans a budget that starts or ends inside a month with its whole limit for it', async () => {
    const { document } = await build(
      [
        budget({ startsOn: '2026-03-20' }),
        budget({ id: 'b2', categoryId: 'rent', category: { name: 'Rent', parent: null }, endsOn: '2026-01-10' }),
      ],
      [],
    );

    expect(document.sections[0].rows.map(line => line[4])).toEqual([100, 100]);
  });

  it('plans a past month at the limit it had then, as the budget card does', async () => {
    const { document } = await build(
      [budget({ limitHistory: [{ until: '2026-02-10', amount: 50 }] })],
      [],
    );

    // January at 50; February, changed inside it, and March at 100.
    expect(document.sections[0].rows[0][4]).toBe(250);
  });

  it('counts a row two budgets cover once in the total', async () => {
    const { document } = await build(
      [
        budget({ id: 'b1' }),
        budget({ id: 'b2', name: 'Trip', goalId: 'g1', goal: { name: 'Lisbon' } }),
      ],
      [row({ categoryKey: 'food', amount: 40 })],
    );

    expect(document.sections[0].rows.map(line => line[2])).toEqual(
      expect.arrayContaining(['Budget', 'Trip · Lisbon']),
    );
    // Planned adds up (two limits); spent does not (one purchase).
    expect(document.sections[0].total?.slice(4, 6)).toEqual([600, 40]);
    expect(document.footer).toEqual([['TOTAL EXPENSES', 40]]);
  });

  it('drops a budget whose goal was archived', async () => {
    const { document } = await build(
      [budget({ goalId: 'gone', goal: null })],
      [row({ categoryKey: 'food', amount: 10 })],
    );

    expect(document.sections[0].rows).toEqual([]);
    expect(document.sections[1].rows).toEqual([['X', 'X', 10]]);
  });

  it('converts a limit in another currency and reports one it cannot convert', async () => {
    const converted = await build([budget({ currency: 'USD' })], [], {}, () => 2);
    expect(converted.document.sections[0].rows[0][4]).toBe(600);
    expect(converted.missingRates).toEqual([]);

    const missing = await build([budget({ currency: 'XYZ' })], [], {}, () => null);
    expect(missing.document.sections[0].rows[0][4]).toBe('—');
    expect(missing.document.sections[0].total?.[4]).toBe('—');
    expect(missing.missingRates).toEqual(['XYZ']);
  });

  it('prints no spending figure while a spending row has no rate', async () => {
    const { document } = await build(
      [budget({})],
      [row({ categoryKey: 'food', unrated: true, originalAmount: 50, originalCurrency: 'XYZ' })],
    );

    expect(document.sections[0].rows[0].slice(4)).toEqual([300, '—', '—', '—']);
    expect(document.sections[0].total?.slice(5)).toEqual(['—', '—', '—']);
    expect(document.footer?.[0]?.[1]).toBe('—');
  });

  it('warns that carried-over amounts are not applied when a budget rolls over', async () => {
    const plain = await build([budget({})], []);
    expect(plain.document.notes).toBeUndefined();

    const rolling = await build([budget({ rolloverMode: BudgetRolloverMode.CARRY })], []);
    expect(rolling.document.notes).toEqual([text.rolloverNote]);
  });

  it('keeps only budgets in the category filter', async () => {
    const { document } = await build(
      [budget({}), budget({ id: 'b2', categoryId: 'rent', category: { name: 'Rent', parent: null } })],
      [],
      { categoryIds: ['rent'] },
    );

    expect(document.sections[0].rows.map(line => line[1])).toEqual(['Rent']);
  });
});
