import type { SelectQueryBuilder } from 'typeorm';
import { netFlowAmountSql, spendingSideSql } from '../../common/utils/counted-transactions.util';
import { roundToScale } from '../../common/utils/money.util';
import {
  joinPaidBack,
  payeeColumnSql,
  payeeNameSql,
} from '../../common/utils/repayment-payee.util';
import { PRIVACY_VIEWER_PARAM } from '../../common/utils/transaction-privacy.util';
import type { DashboardTopCategory, DashboardTopMerchant } from '../../contracts';
import {
  convertRows,
  DAY_SQL,
  type DayConvert,
  type DayRow,
} from '../exchange-rates/day-converter';
import { foldTopCategories, OTHER_CATEGORY_COLOR } from './top-categories';

const UNCATEGORIZED_KEY = '__uncategorized__';

/** Loads the rates for the (currency, day) pairs the rows name. */
type Converter = (rows: Array<{ currency: string; day: string }>) => Promise<DayConvert>;

/**
 * The dashboard's top lists: rows are grouped by currency, day and amount with a count, so each
 * converts at its own day's rate and rounds on its own (`convertRows`), whatever grouped them.
 */
export async function topMerchants(
  query: SelectQueryBuilder<any>,
  viewerMemberId: string | null,
  targetCurrency: string,
  converter: Converter,
): Promise<DashboardTopMerchant[]> {
  // Another member's private rows count under the placeholder, not their merchant. Money paid
  // back for an expense counts under the expense's merchant (`payeeNameSql`).
  const name = payeeNameSql('t');
  const merchant = payeeColumnSql('t', 'counterparty_name');
  const result = await joinPaidBack(query, 't')
    .select(name, 'name')
    .addSelect('t.currency', 'currency')
    .addSelect(DAY_SQL, 'day')
    // A refund takes its merchant's spending off; `purchases` counts only the purchases.
    .addSelect(netFlowAmountSql('t'), 'amount')
    .addSelect('COUNT(t.id)', 'count')
    .addSelect("COUNT(t.id) FILTER (WHERE t.transaction_type = 'expense')", 'purchases')
    .andWhere(spendingSideSql('t'))
    .andWhere(`${merchant} IS NOT NULL`)
    .andWhere(`${merchant} != ''`)
    .groupBy(name)
    .addGroupBy('t.currency')
    .addGroupBy(DAY_SQL)
    .addGroupBy(netFlowAmountSql('t'))
    .setParameter(PRIVACY_VIEWER_PARAM, viewerMemberId)
    .getRawMany<DayRow<'name' | 'amount' | 'count' | 'purchases'>>();

  const convert = await converter(result);
  const rows = new Map<string, DashboardTopMerchant>();
  for (const row of result) {
    const existing = rows.get(row.name) ?? { name: row.name, amount: 0, count: 0 };
    existing.amount += convertRows(convert, row, targetCurrency);
    existing.count += Number.parseInt(row.purchases, 10) || 0;
    rows.set(row.name, existing);
  }
  // No rate, no ranking: sums and shares without the unrated rows would read as the whole.
  // `missing` fills as the rows convert, so it is read only here.
  if (convert.missing.length > 0) return [];
  for (const entry of rows.values()) entry.amount = roundToScale(entry.amount, targetCurrency);

  return Array.from(rows.values())
    .filter(entry => entry.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);
}

export async function topCategories(
  query: SelectQueryBuilder<any>,
  targetCurrency: string,
  converter: Converter,
): Promise<DashboardTopCategory[]> {
  const result = await query
    .select('c.id', 'id')
    .addSelect('c.name', 'name')
    .addSelect('c.color', 'color')
    .addSelect('c.icon', 'icon')
    .addSelect('t.currency', 'currency')
    .addSelect(DAY_SQL, 'day')
    .addSelect(netFlowAmountSql('t'), 'amount')
    .addSelect('COUNT(t.id)', 'count')
    .addSelect("COUNT(t.id) FILTER (WHERE t.transaction_type = 'expense')", 'purchases')
    .andWhere(spendingSideSql('t'))
    .groupBy('c.id')
    .addGroupBy('c.name')
    .addGroupBy('c.color')
    .addGroupBy('c.icon')
    .addGroupBy('t.currency')
    .addGroupBy(DAY_SQL)
    .addGroupBy(netFlowAmountSql('t'))
    .getRawMany<
      DayRow<'amount' | 'count' | 'purchases'> &
        Record<'id' | 'name' | 'color' | 'icon', string | null>
    >();

  const convert = await converter(result);
  type Aggregate = Omit<DashboardTopCategory, 'percent'>;
  const rows = new Map<string, Aggregate>();
  for (const row of result) {
    const key = row.id || UNCATEGORIZED_KEY;
    const existing = rows.get(key) ?? {
      id: row.id || null,
      name: row.name,
      color: row.color || OTHER_CATEGORY_COLOR,
      icon: row.icon || null,
      amount: 0,
      count: 0,
    };
    existing.amount += convertRows(convert, row, targetCurrency);
    existing.count += Number.parseInt(row.purchases, 10) || 0;
    rows.set(key, existing);
  }
  if (convert.missing.length > 0) return [];
  for (const entry of rows.values()) entry.amount = roundToScale(entry.amount, targetCurrency);

  // A category refunds outweigh has nothing to rank: it is not a share of the spending.
  return foldTopCategories([...rows.values()].filter(entry => entry.amount > 0));
}
