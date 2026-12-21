import {
  flowAmountSql,
  flowsSql,
  incomeSideSql,
  netFlowAmountSql,
  refundSql,
  spendingSideSql,
} from '../../common/utils/counted-transactions.util';
import { roundToScale } from '../../common/utils/money.util';
import { convertRows, type DayConvert, type DayRow } from '../exchange-rates/day-converter';

/**
 * What one transaction adds to the dashboard's income, spending and refunds, as SELECT columns
 * (read by `foldFlowRows`). Refunds take spending off instead of counting as income
 * (`netFlowAmountSql`); `refunded` is the money that came back that way, as a positive figure, so
 * a screen can say what lowered the spending.
 */
export function snapshotFlowColumns(): string[] {
  return [
    `CASE WHEN ${incomeSideSql('t')} AND ${flowsSql('t')} THEN ${flowAmountSql('t')} ELSE 0 END AS income`,
    `CASE WHEN ${spendingSideSql('t')} AND ${flowsSql('t')} THEN ${netFlowAmountSql('t')} ELSE 0 END AS expense`,
    `CASE WHEN ${refundSql('t')} AND ${flowsSql('t')} THEN ${flowAmountSql('t')} ELSE 0 END AS refunded`,
  ];
}

/** The rows' income, spending and refunds in `target`, each row converted at its own day. */
export function foldFlowRows(
  convert: DayConvert,
  rows: Array<DayRow<'income' | 'expense' | 'refunded' | 'count'>>,
  target: string,
): { income: number; expense: number; refunded: number } {
  const sums = { income: 0, expense: 0, refunded: 0 };
  for (const row of rows) {
    const bucket = { count: row.count, currency: row.currency, day: row.day };
    for (const key of ['income', 'expense', 'refunded'] as const) {
      sums[key] += convertRows(convert, { ...bucket, amount: row[key] }, target);
    }
  }
  // Rows rounded one by one add up with a float tail: round each sum once.
  return {
    income: roundToScale(sums.income, target),
    expense: roundToScale(sums.expense, target),
    refunded: roundToScale(sums.refunded, target),
  };
}
