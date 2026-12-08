import { describe, expect, it } from 'vitest';
import { buildTopCategoriesBarChart, buildTopCategoriesSourceChart, buildTopCategoriesTrendChart } from './top-categories.chart';
import { buildTopMerchantsBarChart, buildTopMerchantsSourceChart, buildTopMerchantsTrendChart } from './top-merchants.chart';
import { buildTopSpendersBarChart, buildTopSpendersSourceChart, buildTopSpendersTrendChart } from './top-spenders.chart';

type Series = { series: Array<{ data: Array<number | { value: number }> }> };
const values = (chart: unknown): number[] =>
  (chart as Series).series[0].data.map(point => (typeof point === 'number' ? point : point.value));

const labels = { sourceStatement: 'Statements', sourceReceipt: 'Receipts' };
const totals = { statementTotal: 12.3456, receiptTotal: 1500.4 };
const flows = { income: 'income', spend: 'spend' } as const;
const points = [{ dateValue: '2026-03-01', amount: 12.3456 }];
const row = (currency: string, total: number) => ({ category: 'Food', total, currency }) as never;

describe.each([
  ['categories', buildTopCategoriesBarChart, buildTopCategoriesSourceChart, buildTopCategoriesTrendChart],
  ['merchants', buildTopMerchantsBarChart, buildTopMerchantsSourceChart, buildTopMerchantsTrendChart],
  ['spenders', buildTopSpendersBarChart, buildTopSpendersSourceChart, buildTopSpendersTrendChart],
] as const)('top %s charts round to the currency', (_name, bar, source, trend) => {
  it('keeps the fils of a dinar and the whole yen', () => {
    expect(values(bar([row('KWD', 12.3456)], 'dark'))).toEqual([12.346]);
    expect(values(bar([row('JPY', 1500.4)], 'dark'))).toEqual([1500]);
    expect(values(source(totals, labels, 'KWD'))).toEqual([12.346, 1500.4]);
    expect(values(source(totals, labels, 'JPY'))).toEqual([12, 1500]);
    expect(values(trend(points, flows.spend, { totalIncome: 'In', totalSpend: 'Out' }, 'dark', 'KWD'))).toEqual([12.346]);
    expect(values(trend(points, flows.spend, { totalIncome: 'In', totalSpend: 'Out' }, 'dark', 'JPY'))).toEqual([12]);
  });

  it('keeps the cents of a euro', () => {
    expect(values(source(totals, labels, 'EUR'))).toEqual([12.35, 1500.4]);
  });
});
