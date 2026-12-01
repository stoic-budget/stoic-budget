import { CustomTableMixedMoneyService } from '../../../src/modules/custom-tables/custom-table-mixed-money.service';
import {
  buildTableMoney,
  combinePartials,
  labelConvertedSummaries,
  moneyKeysOf,
} from '../../../src/modules/custom-tables/helpers/money-totals';
import { TableEvaluator } from '../../../src/modules/custom-tables/helpers/table-evaluator';

/**
 * Sums over money in several currencies convert each value at today's rate
 * into the display currency first (#648): 500 UAH + 300 EUR is never 800.
 */
const DISPLAY = 'EUR';
/** Today's rates into EUR; XTS has none. */
const RATES: Record<string, number> = { EUR: 1, UAH: 0.02, USD: 0.5 };
const rates = { currency: DISPLAY, rateOf: (code: string) => RATES[code] ?? null };
const rowCurrency = { codeKey: 'code', money: new Set(['amount']) };

type Row = { amount: number; code: string };
const inDisplay = (rows: Row[]) =>
  rows.reduce((sum, row) => sum + (RATES[row.code] === undefined ? 0 : row.amount * RATES[row.code]), 0);

function evaluate(rows: Row[], formulas: Array<{ key: string; expression: string }> = []) {
  const data = rows.map(row => ({ ...row }));
  const keys = moneyKeysOf(rowCurrency, formulas);
  const money = buildTableMoney(data, rowCurrency, keys, rates, DISPLAY);
  const evaluator = new TableEvaluator(data, money);
  evaluator.computeAll(formulas);
  return { evaluator, money, summary: evaluator.summaryContext() };
}

const MIXED: Row[] = [
  { amount: 500, code: 'UAH' },
  { amount: 300, code: 'EUR' },
  { amount: 40, code: 'USD' },
  { amount: -60, code: 'UAH' },
];

describe('custom table sums over several currencies (#648)', () => {
  it('a mixed SUM equals the sum of each value converted at today\'s rate', () => {
    const { summary } = evaluate(MIXED);

    expect(summary.aggregate('sum', 'amount')).toBeCloseTo(inDisplay(MIXED), 10);
    expect(summary.aggregate('sum', 'amount')).toBeCloseTo(500 * 0.02 + 300 + 40 * 0.5 - 60 * 0.02, 10);
  });

  it('converts AVERAGE, MIN, MAX and SUMIF the same way, and counts amounts as they are', () => {
    const { summary } = evaluate(MIXED);
    const converted = MIXED.map(row => row.amount * RATES[row.code]);

    expect(summary.aggregate('avg', 'amount')).toBeCloseTo(inDisplay(MIXED) / 4, 10);
    expect(summary.aggregate('min', 'amount')).toBeCloseTo(Math.min(...converted), 10);
    expect(summary.aggregate('max', 'amount')).toBeCloseTo(Math.max(...converted), 10);
    expect(summary.conditional('sumif', 'amount', 'code', 'UAH')).toBeCloseTo((500 - 60) * 0.02, 10);
    expect(summary.aggregate('count', 'amount')).toBe(4);
  });

  it('leaves a table in one currency exactly as it was: no conversion at all', () => {
    const single: Row[] = [
      { amount: 500, code: 'UAH' },
      { amount: 300, code: ' uah ' },
    ];
    const { money, summary } = evaluate(single);

    expect(money).toBeNull();
    expect(summary.aggregate('sum', 'amount')).toBe(800);
  });

  it('does not depend on the order of the rows', () => {
    const forward = evaluate(MIXED).summary;
    const backward = evaluate([...MIXED].reverse()).summary;
    const shuffled = evaluate([MIXED[2], MIXED[0], MIXED[3], MIXED[1]]).summary;

    for (const fn of ['sum', 'avg', 'min', 'max'] as const) {
      expect(backward.aggregate(fn, 'amount')).toBeCloseTo(forward.aggregate(fn, 'amount') as number, 10);
      expect(shuffled.aggregate(fn, 'amount')).toBeCloseTo(forward.aggregate(fn, 'amount') as number, 10);
    }
  });

  it('never adds a currency without a rate 1:1: it is left out and named', () => {
    const rows: Row[] = [...MIXED, { amount: 1000, code: 'XTS' }];
    const { money, summary } = evaluate(rows);

    expect(summary.aggregate('sum', 'amount')).toBeCloseTo(inDisplay(MIXED), 10);
    expect(summary.runningSum('amount')).toBeCloseTo(inDisplay(MIXED), 10);
    expect(money?.missing).toEqual(['XTS']);
  });

  it('ends RUNNING_SUM on the same figure as SUM, in any row order', () => {
    for (const rows of [MIXED, [...MIXED].reverse(), [...MIXED, { amount: 9, code: 'XTS' }]]) {
      const { evaluator, summary } = evaluate(rows, [
        { key: 'running', expression: 'RUNNING_SUM([amount])' },
        { key: 'total', expression: 'SUM([amount])' },
      ]);
      const last = evaluator.rows[evaluator.rows.length - 1];

      expect(last.running).toBeCloseTo(last.total as number, 10);
      expect(last.running).toBeCloseTo(summary.aggregate('sum', 'amount') as number, 10);
    }
  });

  it('converts a formula over the money row by row when it is summed', () => {
    const { summary } = evaluate(MIXED, [{ key: 'double', expression: '[amount] * 2' }]);

    expect(summary.aggregate('sum', 'double')).toBeCloseTo(2 * inDisplay(MIXED), 10);
  });

  it('says which summaries over money are converted, and what was left out', () => {
    const { money } = evaluate([...MIXED, { amount: 1, code: 'XTS' }]);
    new TableEvaluator([...MIXED, { amount: 1, code: 'XTS' }], money).summaryContext().aggregate('sum', 'amount');

    const answer = labelConvertedSummaries(money, {
      items: [
        { expression: 'SUM([amount])', resultType: 'number', value: 10 },
        { expression: 'COUNTA([code])', resultType: 'number', value: 5 },
      ],
    });

    expect(answer).toEqual({
      items: [
        { expression: 'SUM([amount])', resultType: 'number', value: 10, currency: 'EUR', convertedAtTodayRate: true },
        { expression: 'COUNTA([code])', resultType: 'number', value: 5 },
      ],
      missingRates: ['XTS'],
    });
  });
});

describe('database totals per currency (#648)', () => {
  const partials = [
    { code: 'UAH', sum: 440, count: 2, min: -60, max: 500 },
    { code: 'EUR', sum: 300, count: 1, min: 300, max: 300 },
    { code: 'XTS', sum: 1000, count: 1, min: 1000, max: 1000 },
  ];

  it('converts each currency\'s share, leaves out and names the one without a rate', () => {
    expect(combinePartials('sum', partials, rates.rateOf)).toEqual({ value: 440 * 0.02 + 300, missing: ['XTS'] });
    expect(combinePartials('avg', partials, rates.rateOf).value).toBeCloseTo((440 * 0.02 + 300) / 3, 10);
    expect(combinePartials('min', partials, rates.rateOf).value).toBeCloseTo(-60 * 0.02, 10);
    expect(combinePartials('max', partials, rates.rateOf).value).toBe(300);
  });

  it('gives no figure when no currency has a rate', () => {
    expect(combinePartials('sum', [partials[2]], rates.rateOf)).toEqual({ value: null, missing: ['XTS'] });
  });

  it('turns the column total of a mixed scope into the converted one, labelled', async () => {
    // The shares the database returns for the scope, per row code; '' is a row without one.
    const shares = [
      { mm_code: 'UAH', mm_sum_0: '440', mm_count_0: '2', mm_min_0: '-60', mm_max_0: '500' },
      { mm_code: 'XTS', mm_sum_0: '1000', mm_count_0: '1', mm_min_0: '1000', mm_max_0: '1000' },
      { mm_code: '', mm_sum_0: '7', mm_count_0: '1', mm_min_0: '7', mm_max_0: '7' },
    ];
    const query: Record<string, unknown> = {};
    for (const method of ['orderBy', 'setParameter', 'select', 'groupBy', 'addSelect', 'addGroupBy']) {
      query[method] = vi.fn(() => query);
    }
    query.getRawMany = vi.fn(async () => shares);
    const columns = [
      { key: 'amount', type: 'currency', config: { source: { field: 'amount' } } },
      { key: 'code', type: 'text', config: { source: { field: 'currency' } } },
    ];
    const service = new CustomTableMixedMoneyService(
      {} as never,
      { find: vi.fn(async () => columns) } as never,
      { getRateOrNull: vi.fn(async (code: string) => RATES[code] ?? null) } as never,
      { resolve: vi.fn(async () => DISPLAY) } as never,
    );

    const totals = await service.totals('ws-1', 'table-1', async () => query as never);
    const items = await totals.flat(
      [
        { col: 'amount', fn: 'sum', value: 1447 },
        { col: 'amount', fn: 'count', value: 4 },
      ],
      { currency_codes: '3', currency_code: '' },
    );

    expect(items).toEqual([
      {
        col: 'amount',
        fn: 'sum',
        value: 440 * 0.02 + 7,
        currency: 'EUR',
        convertedAtTodayRate: true,
        missingRates: ['XTS'],
      },
      { col: 'amount', fn: 'count', value: 4 },
    ]);
  });
});
