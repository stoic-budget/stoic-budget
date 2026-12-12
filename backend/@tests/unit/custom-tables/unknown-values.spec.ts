import {
  evaluateFormula,
  evaluateFormulaDetailed,
} from '../../../src/modules/custom-tables/helpers/formula-evaluator';
import {
  buildTableMoney,
  labelConvertedSummaries,
  mixesCurrencies,
  moneyKeysOf,
} from '../../../src/modules/custom-tables/helpers/money-totals';
import { TableEvaluator } from '../../../src/modules/custom-tables/helpers/table-evaluator';

/**
 * A total with no figure (a row in a currency without a rate) is unknown, not
 * zero: whatever reads it is unknown too, and takes no branch on it.
 */
const RATES: Record<string, number> = { EUR: 1, UAH: 0.02 };
const rates = { currency: 'EUR', rateOf: (code: string) => RATES[code] ?? null };
const rowCurrency = { codeKey: 'code', money: new Set(['amount']) };

type Row = { amount: number; code: string; flag?: string };
const RATED: Row[] = [
  { amount: 100, code: 'EUR' },
  { amount: 500, code: 'UAH' },
  { amount: 10, code: 'EUR' },
];
/** The middle row is in a currency without a rate. */
const UNRATED: Row[] = [RATED[0], { amount: 5, code: 'XTS' }, RATED[2]];

function table(rows: Row[], expressions: Record<string, string>) {
  const formulas = Object.entries(expressions).map(([key, expression]) => ({ key, expression }));
  const data = rows.map(row => ({ ...row }));
  const keys = moneyKeysOf(rowCurrency, formulas);
  const money = mixesCurrencies(data, 'code') ? buildTableMoney('code', keys, rates, () => 'EUR') : null;
  const evaluator = new TableEvaluator(data, money);
  evaluator.computeAll(formulas);
  return { evaluator, money, column: (key: string) => evaluator.rows.map(row => row[key]) };
}

describe('an unknown total spreads to what reads it', () => {
  it('arithmetic: a figure plus an unknown running sum is unknown, not the figure alone', () => {
    const { column } = table(UNRATED, { plus: '1 + RUNNING_SUM([amount])' });

    // Row 1 is the first without a rate: from there on the running figure is unknown.
    expect(column('plus')).toEqual([101, null, null]);
  });

  it('IF takes no branch on an unknown condition', () => {
    const unknown = table(UNRATED, { pick: 'IF(SUM([amount]) > 0, "positive", "other")' });
    const known = table(RATED, { pick: 'IF(SUM([amount]) > 0, "positive", "other")' });

    expect(unknown.column('pick')).toEqual([null, null, null]);
    expect(known.column('pick')).toEqual(['positive', 'positive', 'positive']);
  });

  it('a comparison with an unknown total is unknown, whichever way it is written', () => {
    const { column } = table(UNRATED, {
      gt: 'SUM([amount]) > 0',
      eq: '0 = SUM([amount])',
      ne: 'SUM([amount]) <> 0',
    });

    expect(column('gt')).toEqual([null, null, null]);
    expect(column('eq')).toEqual([null, null, null]);
    expect(column('ne')).toEqual([null, null, null]);
  });

  it('nested functions pass it on, and IFERROR does not turn it into its fallback', () => {
    const { column } = table(UNRATED, {
      nested: 'ROUND(ABS(SUM([amount])) * 2, 1)',
      most: 'MAX(1, SUM([amount]))',
      text: 'CONCAT("total ", SUM([amount]))',
      caught: 'IFERROR(SUM([amount]), 0)',
    });

    for (const key of ['nested', 'most', 'text', 'caught']) {
      expect(column(key)).toEqual([null, null, null]);
    }
  });

  it('SUMIF and AVERAGEIF over rows with an unrated amount are unknown inside a formula', () => {
    const { column } = table(
      UNRATED.map(row => ({ ...row, flag: 'a' })),
      { sumif: 'SUMIF([amount], [flag], "a") + 1', avgif: 'AVERAGEIF([amount], [flag], "a") * 2' },
    );

    expect(column('sumif')).toEqual([null, null, null]);
    expect(column('avgif')).toEqual([null, null, null]);
  });

  it('SUM, COUNT and SUMIF over a stored formula column that holds unknowns are unknown', () => {
    const { column } = table(UNRATED, {
      running: 'RUNNING_SUM([amount])',
      total: 'SUM([running])',
      count: 'COUNT([running]) + 0',
      big: 'SUMIF([running], [running], 100)',
      next: '[running] + 1',
    });

    expect(column('running')).toEqual([100, null, null]);
    expect(column('total')).toEqual([null, null, null]);
    expect(column('count')).toEqual([null, null, null]);
    expect(column('big')).toEqual([null, null, null]);
    // The row before the first unknown still reads its own known figure.
    expect(column('next')).toEqual([101, null, null]);
  });

  it('RUNNING_SUM over a formula column goes unknown at its first unknown cell', () => {
    const { column } = table(UNRATED, { running: 'RUNNING_SUM([amount])', again: 'RUNNING_SUM([running])' });

    expect(column('again')).toEqual([100, null, null]);
  });

  it('PREV of an unknown cell is unknown', () => {
    const { column } = table(UNRATED, { running: 'RUNNING_SUM([amount])', before: 'PREV([running]) + 1' });

    expect(column('before')).toEqual([1, 101, null]);
  });

  it('a summary over an unknown total is a null with no error, and names the missing currency', () => {
    const { evaluator, money } = table(UNRATED, {});
    const context = evaluator.summaryContext();
    const items = ['IF(SUM([amount]) > 0, 1, 0)', 'SUM([amount]) + 1', 'IFERROR(SUM([amount]), 0)'].map(
      expression => ({ expression, resultType: 'number' as const, ...evaluateFormulaDetailed(expression, {}, context) }),
    );

    for (const item of items) {
      expect(item).toMatchObject({ value: null, error: null });
    }
    const answer = labelConvertedSummaries(money, { items });
    expect(answer.missingRates).toEqual(['XTS']);
    for (const item of answer.items) {
      expect(item.missingRates).toEqual(['XTS']);
    }
  });
});

describe('what is not unknown keeps working', () => {
  it('a true zero total is a figure: it takes its branch', () => {
    const zeros: Row[] = [
      { amount: 0, code: 'EUR' },
      { amount: 0, code: 'UAH' },
    ];
    const { column } = table(zeros, { pick: 'IF(SUM([amount]) = 0, "zero", "other")', plus: '1 + SUM([amount])' });

    expect(column('pick')).toEqual(['zero', 'zero']);
    expect(column('plus')).toEqual([1, 1]);
  });

  it('empty cells in a formula column are skipped, not unknown', () => {
    const { column } = table(RATED, { big: 'IF([amount] > 50, [amount], "")', total: 'SUM([big]) + 1' });

    expect(column('total')).toEqual([601, 601, 601]);
  });

  it('an errored formula keeps its error, and IFERROR still covers an error', () => {
    const { evaluator } = table(UNRATED, {});
    const context = evaluator.summaryContext();

    expect(evaluateFormulaDetailed('1 / 0 + SUM([amount])', {}, context).error).not.toBeNull();
    expect(evaluateFormula('IFERROR(1 / 0, 5)', {}, context)).toBe(5);
  });

  it('a column with no values at all is empty, not unknown', () => {
    const { evaluator } = table([{ amount: 0, code: 'EUR' }].slice(0, 0) as Row[], {});
    const context = evaluator.summaryContext();

    expect(evaluateFormula('IF(SUM([amount]) > 0, 1, 2) + RUNNING_SUM([amount])', {}, context)).toBe(2);
  });
});
