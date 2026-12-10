import { CustomTableMixedMoneyService } from '../../../src/modules/custom-tables/custom-table-mixed-money.service';
import {
  buildTableMoney,
  combinePartials,
  convertedFormulaKeys,
  labelConvertedSummaries,
  mixesCurrencies,
  moneyKeysOf,
} from '../../../src/modules/custom-tables/helpers/money-totals';
import { TableEvaluator } from '../../../src/modules/custom-tables/helpers/table-evaluator';
import { UnknownValueError } from '../../../src/modules/custom-tables/helpers/unknown-value';

/**
 * Sums over money in several currencies convert each value at today's rate
 * into the display currency first (#648): 500 UAH + 300 EUR is never 800.
 */
const DISPLAY = 'EUR';
/** Today's rates into EUR; XTS has none. */
const RATES: Record<string, number> = { EUR: 1, UAH: 0.02, USD: 0.5 };
const rates = { currency: DISPLAY, rateOf: (code: string) => RATES[code] ?? null };
const rowCurrency = { codeKey: 'code', money: new Set(['amount']) };

type Row = { amount: number; code: string; kind?: string };
const inDisplay = (rows: Row[]) =>
  rows.reduce((sum, row) => sum + (RATES[row.code] === undefined ? 0 : row.amount * RATES[row.code]), 0);

function evaluate(rows: Row[], formulas: Array<{ key: string; expression: string }> = []) {
  const data = rows.map(row => ({ ...row }));
  const keys = moneyKeysOf(rowCurrency, formulas);
  const money = mixesCurrencies(data, "code") ? buildTableMoney("code", keys, rates, () => DISPLAY) : null;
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

/** A currency without a rate today is named with today as the day one is needed from. */
const gap = (currency: string) => ({ currency, firstDay: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) });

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

  it('never adds a currency without a rate 1:1: the total is unknown and the currency named', () => {
    const rows: Row[] = [...MIXED, { amount: 1000, code: 'XTS' }];
    const { evaluator, money, summary } = evaluate(rows);

    // One row without a rate: every total over the column is unknown, never the rest added up.
    expect(evaluator.aggregate('sum', 'amount')).toBeNull();
    expect(evaluator.aggregate('max', 'amount')).toBeNull();
    // Read inside a formula it is unknown, not null: the formula stops (see unknown-values.spec.ts).
    expect(() => summary.aggregate('sum', 'amount')).toThrow(UnknownValueError);
    expect(() => summary.runningSum('amount')).toThrow(UnknownValueError);
    expect(money?.missing).toEqual(['XTS']);
  });

  it('gives no SUMIF or AVERAGEIF figure over rows when one of them has no rate', () => {
    const rows: Row[] = [...MIXED.map(row => ({ ...row, kind: 'a' })), { amount: 5, code: 'XTS', kind: 'a' }];
    const { summary } = evaluate(rows);

    expect(() => summary.conditional('sumif', 'amount', 'kind', 'a')).toThrow(UnknownValueError);
    expect(() => summary.conditional('averageif', 'amount', 'kind', 'a')).toThrow(UnknownValueError);
    // The rated rows alone still sum, so the null above is the unrated one, not the criterion.
    expect(summary.conditional('sumif', 'amount', 'code', 'EUR')).toBeCloseTo(300, 10);
  });

  it('ends RUNNING_SUM on the same figure as SUM, in any row order', () => {
    for (const rows of [MIXED, [...MIXED].reverse(), [...MIXED, { amount: 9, code: 'XTS' }]]) {
      const { evaluator } = evaluate(rows, [
        { key: 'running', expression: 'RUNNING_SUM([amount])' },
        { key: 'total', expression: 'SUM([amount])' },
      ]);
      const last = evaluator.rows[evaluator.rows.length - 1];

      expect(last.running).toBeCloseTo(last.total as number, 10);
      expect(last.running ?? null).toEqual(evaluator.aggregate('sum', 'amount'));
    }
  });

  it('converts a formula over the money row by row when it is summed', () => {
    const { summary } = evaluate(MIXED, [{ key: 'double', expression: '[amount] * 2' }]);

    expect(summary.aggregate('sum', 'double')).toBeCloseTo(2 * inDisplay(MIXED), 10);
  });

  it('says which summaries over money are converted, and what was left out', () => {
    const { evaluator, money } = evaluate([...MIXED, { amount: 1, code: 'XTS' }]);
    evaluator.aggregate('sum', 'amount');

    const answer = labelConvertedSummaries(money, {
      items: [
        { expression: 'SUM([amount])', resultType: 'number', value: null },
        { expression: 'COUNTA([code])', resultType: 'number', value: 5 },
        { expression: '1/0', resultType: 'number', value: null },
      ],
    });

    // Only the total over money is marked: another null (an error) is not blamed on a rate.
    expect(answer).toEqual({
      items: [
        { expression: 'SUM([amount])', resultType: 'number', value: null, missingRates: ['XTS'] },
        { expression: 'COUNTA([code])', resultType: 'number', value: 5 },
        { expression: '1/0', resultType: 'number', value: null },
      ],
      missingRates: ['XTS'],
    });
  });

  it('does not blame a missing rate for a summary over money that failed for its own reason', () => {
    const { evaluator, money } = evaluate([...MIXED, { amount: 1, code: 'XTS' }]);
    evaluator.aggregate('sum', 'amount');

    const answer = labelConvertedSummaries(money, {
      items: [{ expression: 'SUM([amount])', resultType: 'number', value: null, error: 'bad formula' }],
    });

    expect(answer.items[0]).not.toHaveProperty('missingRates');
  });

  it('keeps a converted figure and its label when every currency has a rate', () => {
    const { money } = evaluate(MIXED);
    const answer = labelConvertedSummaries(money, {
      items: [{ expression: 'SUM([amount])', resultType: 'number', value: 10 }],
    });
    expect(answer.items[0]).toMatchObject({ currency: 'EUR', convertedAtTodayRate: true });
    expect(answer.missingRates).toBeUndefined();
  });
});

describe('database totals per currency (#648)', () => {
  const partials = [
    { code: 'UAH', sum: 440, count: 2, min: -60, max: 500 },
    { code: 'EUR', sum: 300, count: 1, min: 300, max: 300 },
    { code: 'XTS', sum: 1000, count: 1, min: 1000, max: 1000 },
  ];

  it('converts each currency\'s share when every one has a rate', () => {
    const rated = partials.slice(0, 2);
    expect(combinePartials('sum', rated, rates.rateOf)).toEqual({ value: 440 * 0.02 + 300, missing: [] });
    expect(combinePartials('avg', rated, rates.rateOf).value).toBeCloseTo((440 * 0.02 + 300) / 3, 10);
    expect(combinePartials('min', rated, rates.rateOf).value).toBeCloseTo(-60 * 0.02, 10);
    expect(combinePartials('max', rated, rates.rateOf).value).toBe(300);
  });

  it('gives no total, and names the currency, when one share has no rate', () => {
    for (const fn of ['sum', 'avg', 'min', 'max'] as const) {
      expect(combinePartials(fn, partials, rates.rateOf)).toEqual({ value: null, missing: ['XTS'] });
    }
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
        value: null,
        mixedCurrencies: true,
        missingRates: ['XTS'],
        missing: [gap('XTS')],
      },
      { col: 'amount', fn: 'count', value: 4 },
    ]);
  });
});

describe('review fixes (#648)', () => {
  const RATES_UAH: Record<string, number> = { EUR: 1, UAH: 0.02, USD: 0.5 };
  // A source money column whose config currency is UAH, as from-source sets it (the first row's).
  const columns = [
    { key: 'amount', type: 'currency', config: { currency: 'UAH', source: { field: 'amount' } } },
    { key: 'code', type: 'text', config: { source: { field: 'currency' } } },
    { key: 'fx', type: 'number', config: {} },
  ];
  function build(getRateOrNull = vi.fn(async (code: string) => RATES_UAH[code] ?? null)) {
    const service = new CustomTableMixedMoneyService(
      { findOne: vi.fn(async () => ({ id: 't', workspaceId: 'ws' })) } as never,
      { find: vi.fn(async () => columns) } as never,
      { getRateOrNull } as never,
      { resolve: vi.fn(async () => 'EUR') } as never,
    );
    return { service, getRateOrNull };
  }

  it('the footer and SUM count a row without a code in the column\'s currency alike', async () => {
    const rows = [
      { amount: 1000, code: 'UAH' },
      { amount: 100, code: 'USD' },
      { amount: 500, code: '' },
    ];
    const { service } = build();
    const money = await service.forRows('t', columns as never, [], rows);
    const formulaSum = new TableEvaluator(rows, money).summaryContext().aggregate('sum', 'amount');
    const shares = [
      { mm_code: 'UAH', mm_sum_0: '1000', mm_count_0: '1', mm_min_0: '1000', mm_max_0: '1000' },
      { mm_code: 'USD', mm_sum_0: '100', mm_count_0: '1', mm_min_0: '100', mm_max_0: '100' },
      { mm_code: '', mm_sum_0: '500', mm_count_0: '1', mm_min_0: '500', mm_max_0: '500' },
    ];
    const query: Record<string, unknown> = {};
    for (const m of ['orderBy', 'setParameter', 'select', 'groupBy', 'addSelect', 'addGroupBy']) query[m] = vi.fn(() => query);
    query.getRawMany = vi.fn(async () => shares);
    const totals = await service.totals('ws', 't', async () => query as never);
    const [footer] = await totals.flat([{ col: 'amount', fn: 'sum', value: 1600 }], { currency_codes: '3', currency_code: '' });

    // The 500 is UAH, as its cell shows: (1000 + 500) * 0.02 + 100 * 0.5.
    expect(footer.value).toBeCloseTo(80, 10);
    expect(formulaSum).toBeCloseTo(80, 10);
  });

  it('never converts a formula that combines the money with another column ([amount] * [fx])', async () => {
    const rows = [
      { amount: 1000, code: 'UAH', fx: 0.02 }, // 20 EUR
      { amount: 100, code: 'USD', fx: 0.5 }, // 50 EUR
    ];
    const formulas = [{ key: 'eur', expression: '[amount] * [fx]' }];
    const { service } = build();
    const money = await service.forRows('t', columns as never, formulas, rows);
    const evaluator = new TableEvaluator(rows, money);
    evaluator.computeAll(formulas);

    expect(evaluator.summaryContext().aggregate('sum', 'eur')).toBeCloseTo(70, 10);
  });

  it('takes only an unambiguous shape of the money as money in the row\'s currency', () => {
    const rowCurrency = { codeKey: 'code', money: new Set(['amount']) };
    const shapes: Record<string, boolean> = {
      '[amount]': true,
      '-[amount]': true,
      '[amount] + 5': true,
      '[amount] - 5': true,
      '[amount] * 2': true,
      '2 * [amount]': true,
      '[amount] / 4': true,
      '([amount] * 2)': true,
      '[amount] * [fx]': false,
      '[amount] / [fx]': false,
      '[amount] + [fee]': false,
      '4 / [amount]': false,
      'IF([code] = "UAH", [amount] * 0.02, [amount])': false,
      'ABS([amount])': false,
    };
    for (const [expression, money] of Object.entries(shapes)) {
      const keys = moneyKeysOf(rowCurrency, [{ key: 'f', expression }]);
      expect([expression, keys.has('f')]).toEqual([expression, money]);
    }
  });

  it('looks up no rate for a table in one currency', async () => {
    const rows = [
      { amount: 10, code: 'USD' },
      { amount: 20, code: 'USD' },
    ];
    const { service, getRateOrNull } = build();

    await expect(service.forRows('t', columns as never, [], rows)).resolves.toBeNull();
    expect(getRateOrNull).not.toHaveBeenCalled();
  });

  it('names the currencies when no rate is known at all, instead of "several currencies"', async () => {
    const shares = [
      { mm_code: 'XTS', mm_sum_0: '10', mm_count_0: '1', mm_min_0: '10', mm_max_0: '10' },
      { mm_code: 'XTB', mm_sum_0: '5', mm_count_0: '1', mm_min_0: '5', mm_max_0: '5' },
    ];
    const query: Record<string, unknown> = {};
    for (const m of ['orderBy', 'setParameter', 'select', 'groupBy', 'addSelect', 'addGroupBy']) query[m] = vi.fn(() => query);
    query.getRawMany = vi.fn(async () => shares);
    const { service } = build();
    const totals = await service.totals('ws', 't', async () => query as never);
    const [footer] = await totals.flat([{ col: 'amount', fn: 'sum', value: 15 }], { currency_codes: '2', currency_code: 'XTB' });

    expect(footer).toEqual({ col: 'amount', fn: 'sum', value: null, mixedCurrencies: true, missingRates: ['XTB', 'XTS'], missing: ['XTB', 'XTS'].map(gap) });
  });
});

describe('formula columns whose cells are converted (#648)', () => {
  it('are the ones that add the money up over the table', () => {
    const money = moneyKeysOf({ codeKey: 'code', money: new Set(['amount']) }, [
      { key: 'double', expression: '[amount] * 2' },
    ]);
    const keys = convertedFormulaKeys(
      [
        { key: 'total', expression: 'SUM([amount])' },
        { key: 'running', expression: 'RUNNING_SUM([double])' },
        { key: 'double', expression: '[amount] * 2' },
        { key: 'count', expression: 'COUNTA([code])' },
      ],
      money,
    );

    expect(keys).toEqual(['total', 'running']);
  });
});

describe('a share of the total is a ratio, never money (#648)', () => {
  it('adds up to 1 over a mixed table: the row amount converts like the total', () => {
    const { evaluator } = evaluate(MIXED, [{ key: 'share', expression: '[amount] / SUM([amount])' }]);
    const shares = evaluator.rows.map(row => row.share as number);

    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(shares[0]).toBeCloseTo((500 * 0.02) / inDisplay(MIXED), 10);
  });

  it('is not labelled with a currency, while a money figure over the table is', () => {
    const money = moneyKeysOf(rowCurrency, []);
    const keys = convertedFormulaKeys(
      [
        { key: 'share', expression: '[amount] / SUM([amount])' },
        { key: 'percent', expression: '[amount] / SUM([amount]) * 100' },
        { key: 'ratio', expression: 'SUM([amount]) / MAX([amount])' },
        { key: 'mean', expression: 'SUM([amount]) / COUNT([amount])' },
        { key: 'running', expression: 'RUNNING_SUM([amount])' },
      ],
      money,
    );
    const { money: tableMoney } = evaluate(MIXED);
    const summaries = labelConvertedSummaries(tableMoney, {
      items: [{ expression: '[amount] / SUM([amount])', resultType: 'number', value: 0.5 }],
    });

    expect(keys).toEqual(['mean', 'running']);
    expect(summaries.items[0]).not.toHaveProperty('currency');
  });
});

describe('PREV over money in a table of several currencies (#648)', () => {
  it('reads the previous row in the display currency too', () => {
    // 1000 UAH is 20 EUR: the change from it to 100 EUR is 80, not -900.
    const rows: Row[] = [
      { amount: 1000, code: 'UAH' },
      { amount: 100, code: 'EUR' },
    ];
    const { evaluator } = evaluate(rows, [{ key: 'change', expression: '[amount] - PREV([amount])' }]);

    expect(evaluator.rows[1].change).toBeCloseTo(80, 10);
  });

  it('keeps a running balance over PREV of a computed column as it was', () => {
    const rows: Row[] = [
      { amount: 1000, code: 'UAH' },
      { amount: 100, code: 'EUR' },
    ];
    const { evaluator } = evaluate(rows, [{ key: 'bal', expression: 'PREV([bal]) + [amount]' }]);

    expect(evaluator.rows.map(row => row.bal)).toEqual([20, 120]);
  });
});
