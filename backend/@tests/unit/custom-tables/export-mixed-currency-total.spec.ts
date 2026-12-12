import * as xlsx from 'xlsx';
import { CustomTableExportService } from '../../../src/modules/custom-tables/custom-table-export.service';
import { buildTableMoney, moneyKeysOf } from '../../../src/modules/custom-tables/helpers/money-totals';
import { TableEvaluator } from '../../../src/modules/custom-tables/helpers/table-evaluator';

const RATES: Record<string, number> = { EUR: 1, UAH: 0.02 };
const rates = { currency: 'EUR', rateOf: (code: string) => RATES[code] ?? null };
const keys = moneyKeysOf({ codeKey: 'code', money: new Set(['amount']) }, []);
const rows = [
  { amount: 500, code: 'UAH' },
  { amount: 300, code: 'EUR' },
];

async function totalCell(mixed: boolean, aggregate: string, data = rows) {
  const money = mixed ? buildTableMoney('code', keys, rates, () => 'EUR') : null;
  const evaluator = new TableEvaluator(
    data.map(row => ({ ...row })),
    money,
  );
  const service = Object.assign(Object.create(CustomTableExportService.prototype), {
    formulaRecalc: { buildEvaluator: async () => ({ evaluator }) },
  });
  const worksheet = xlsx.utils.aoa_to_sheet([['Amount'], [500], [300]]);
  await service.appendExportTotals(
    worksheet,
    { id: 'table-1', viewSettings: { columns: { amount: { aggregate } } } },
    [{ key: 'amount' }],
    rows.length,
  );
  return worksheet.A4;
}

describe('the total under an exported money column', () => {
  it('is the converted figure, not a formula that adds raw currencies, when rows mix them', async () => {
    const cell = await totalCell(true, 'sum');

    expect(cell.v).toBe(310);
    expect(cell.f).toBeUndefined();
  });

  it('stays a live formula in one currency', async () => {
    await expect(totalCell(false, 'sum')).resolves.toMatchObject({ f: 'SUM(A2:A3)', v: 800 });
  });

  it('keeps counting with a formula whatever the currencies', async () => {
    await expect(totalCell(true, 'count')).resolves.toMatchObject({ f: 'COUNTA(A2:A3)', v: 2 });
  });

  it('names the currency instead of leaving a blank or a smaller sum when one has no rate', async () => {
    const cell = await totalCell(true, 'sum', [...rows, { amount: 5, code: 'XTS' }]);

    expect(cell).toMatchObject({ t: 's', v: 'no rate for XTS' });
    expect(cell.f).toBeUndefined();
  });

  it('writes a note, not a live SUM that Excel would show as 0, over a formula column with unknown cells', async () => {
    const evaluator = {
      money: { keys: new Map(), missing: ['XTS'] },
      aggregate: () => null,
      isUnknown: () => true,
    };
    const service = Object.assign(Object.create(CustomTableExportService.prototype), {
      formulaRecalc: { buildEvaluator: async () => ({ evaluator }) },
    });
    const worksheet = xlsx.utils.aoa_to_sheet([['Share'], [null], [null]]);

    await service.appendExportTotals(
      worksheet,
      { id: 'table-1', viewSettings: { columns: { share: { aggregate: 'sum' } } } },
      [{ key: 'share' }],
      2,
    );

    expect(worksheet.A4).toMatchObject({ t: 's', v: 'no rate for XTS' });
    expect(worksheet.A4.f).toBeUndefined();
  });

  it('with the real evaluator: a formula column over an unrated row exports a note, not a live SUM', async () => {
    const data = [
      { amount: 500, code: 'UAH' },
      { amount: 5, code: 'XTS' },
      { amount: 300, code: 'EUR' },
    ];
    const formulas = [{ key: 'share', expression: 'SUM([amount])' }];
    const formulaKeys = moneyKeysOf({ codeKey: 'code', money: new Set(['amount']) }, formulas);
    const money = buildTableMoney('code', formulaKeys, rates, () => 'EUR');
    const evaluator = new TableEvaluator(
      data.map(row => ({ ...row })),
      money,
    );
    evaluator.computeAll(formulas);
    const service = Object.assign(Object.create(CustomTableExportService.prototype), {
      formulaRecalc: { buildEvaluator: async () => ({ evaluator }) },
    });
    const worksheet = xlsx.utils.aoa_to_sheet([['Share'], [null], [null], [null]]);

    await service.appendExportTotals(
      worksheet,
      { id: 'table-1', viewSettings: { columns: { share: { aggregate: 'sum' } } } },
      [{ key: 'share' }],
      3,
    );

    expect(worksheet.A5).toMatchObject({ t: 's' });
    expect(worksheet.A5.f).toBeUndefined();
    expect(String(worksheet.A5.v)).toMatch(/XTS|—/);
  });
});
