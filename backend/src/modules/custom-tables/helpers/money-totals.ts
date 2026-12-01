import type { SelectQueryBuilder } from 'typeorm';
import {
  type CustomTableColumn,
  CustomTableColumnType,
} from '../../../entities/custom-table-column.entity';
import type { CustomTableRow } from '../../../entities/custom-table-row.entity';
import type { CustomTableAggregateFn } from '../dto/list-custom-table-rows.dto';
import { collectFieldRefs, needsTableContext } from './formula-evaluator';
import type { RowCurrency } from './row-query';
import { buildTypedValueExprs } from './row-query';

/**
 * Sums over money of several currencies (#648): every value is converted to
 * one display currency (the workspace's) at today's rate before it is added,
 * so 500 UAH + 300 EUR is never "800" of anything. A currency without a rate
 * is left out and named, never added 1:1. A table whose rows share one
 * currency is not touched.
 */

/** Today's rate from a code to the display currency; null when there is none. */
export interface TodayRates {
  currency: string;
  rateOf(code: string): number | null;
}

const sourceField = (column: Pick<CustomTableColumn, 'config'>): unknown =>
  (column.config?.source as { field?: unknown } | undefined)?.field;

/** The row-currency layout of a table that keeps each row's code; null otherwise. */
export function rowCurrencyOf(
  columns: Array<Pick<CustomTableColumn, 'key' | 'type' | 'config'>>,
): RowCurrency | null {
  const code = columns.find(
    c => c.type === CustomTableColumnType.TEXT && sourceField(c) === 'currency',
  );
  const money = columns.filter(c => c.type === CustomTableColumnType.CURRENCY && sourceField(c));
  return code ? { codeKey: code.key, money: new Set(money.map(c => c.key)) } : null;
}

/** A row's currency code, upper case; '' when it has none. */
export const rowCodeOf = (row: Record<string, unknown>, codeKey: string): string =>
  typeof row[codeKey] === 'string' ? (row[codeKey] as string).trim().toUpperCase() : '';

/** The codes rates are needed for: each row's own, and `fallback` for rows without one. */
export function codesOf(
  rows: Array<Record<string, unknown>>,
  codeKey: string,
  fallback: string,
): Set<string> {
  return new Set(rows.map(row => rowCodeOf(row, codeKey) || fallback));
}

/**
 * The columns whose cells are in their row's currency: the money the source
 * fills, and a formula over it row by row ([amount] * 2). A formula over the
 * whole table (SUM, RUNNING_SUM) is already in the display currency.
 */
export function moneyKeysOf(
  rowCurrency: RowCurrency,
  formulaColumns: Array<{ key: string; expression: string }>,
): Set<string> {
  const keys = new Set(rowCurrency.money);
  for (const column of formulaColumns) {
    try {
      const perRow = !needsTableContext(column.expression);
      if (perRow && collectFieldRefs(column.expression).some(key => keys.has(key))) {
        keys.add(column.key);
      }
    } catch {
      // An invalid formula has no value to convert.
    }
  }
  return keys;
}

/** How the evaluator adds money cells of a table whose rows are in several currencies. */
export interface TableMoney {
  keys: Set<string>;
  currency: string;
  /** `value`, a cell of `row`, in the display currency; null (left out) without a rate. */
  convert(row: Record<string, unknown>, value: number): number | null;
  /** Currencies left out so far, sorted. */
  readonly missing: string[];
}

/** Null when the rows share one currency: those tables add as they always did. */
export function buildTableMoney(
  rows: Array<Record<string, unknown>>,
  rowCurrency: RowCurrency,
  keys: Set<string>,
  rates: TodayRates,
  fallback: string,
): TableMoney | null {
  if (new Set(rows.map(row => rowCodeOf(row, rowCurrency.codeKey))).size < 2) return null;
  const missing = new Set<string>();
  return {
    keys,
    currency: rates.currency,
    convert: (row, value) => {
      const code = rowCodeOf(row, rowCurrency.codeKey) || fallback;
      const rate = rates.rateOf(code);
      if (rate === null) missing.add(code);
      return rate === null ? null : value * rate;
    },
    get missing() {
      return [...missing].sort();
    },
  };
}

/** One currency's share of a money total, as the database adds it up. */
export interface MoneyPartial {
  code: string;
  sum: number;
  count: number;
  min: number | null;
  max: number | null;
}

/**
 * A sum, average, minimum or maximum of money over several currencies, each
 * share converted first. Rates are positive, so the converted minimum is the
 * least of the converted per-currency minimums. Null when no share had a rate.
 */
export function combinePartials(
  fn: Exclude<CustomTableAggregateFn, 'count'>,
  partials: MoneyPartial[],
  rateOf: (code: string) => number | null,
): { value: number | null; missing: string[] } {
  const missing = new Set<string>();
  const rated: Array<MoneyPartial & { rate: number }> = [];
  for (const partial of partials) {
    if (partial.count === 0) continue;
    const rate = rateOf(partial.code);
    if (rate === null) missing.add(partial.code);
    else rated.push({ ...partial, rate });
  }
  const left = [...missing].sort();
  if (!rated.length) return { value: null, missing: left };
  const sum = rated.reduce((total, part) => total + part.sum * part.rate, 0);
  const count = rated.reduce((total, part) => total + part.count, 0);
  const ends = (pick: 'min' | 'max') =>
    rated.filter(part => part[pick] !== null).map(part => (part[pick] as number) * part.rate);
  const value =
    fn === 'sum'
      ? sum
      : fn === 'avg'
        ? sum / count
        : fn === 'min'
          ? Math.min(...ends('min'))
          : Math.max(...ends('max'));
  return { value, missing: left };
}

/**
 * SELECT for the per-currency shares of `cols` (money columns), grouped by
 * the row's code and, for group totals, by `groupBy` as `groupRows` groups.
 */
export function selectMoneyPartials(
  query: SelectQueryBuilder<CustomTableRow>,
  codeKey: string,
  cols: string[],
  groupBy?: string,
): SelectQueryBuilder<CustomTableRow> {
  query.orderBy().setParameter('mm_code', codeKey);
  const code = `COALESCE(UPPER(TRIM(${buildTypedValueExprs('mm_code').textExpr})), '')`;
  const selections = [`${code} AS "mm_code"`];
  cols.forEach((col, index) => {
    query.setParameter(`mm_col_${index}`, col);
    const num = buildTypedValueExprs(`mm_col_${index}`).numericExpr;
    selections.push(
      `SUM(${num}) AS "mm_sum_${index}"`,
      `COUNT(${num}) AS "mm_count_${index}"`,
      `MIN(${num}) AS "mm_min_${index}"`,
      `MAX(${num}) AS "mm_max_${index}"`,
    );
  });
  query.select(selections).groupBy(code);
  if (groupBy) {
    query.setParameter('mm_group', groupBy);
    const group = buildTypedValueExprs('mm_group').textExpr;
    query.addSelect(`${group}`, 'mm_group').addGroupBy(group);
  }
  return query;
}

/** One raw row of `selectMoneyPartials` as the share of column `index`. */
export function partialOf(raw: Record<string, unknown>, index: number): MoneyPartial {
  const num = (value: unknown) =>
    value === null || value === undefined ? null : Number(value as string);
  return {
    code: String(raw.mm_code ?? ''),
    sum: num(raw[`mm_sum_${index}`]) ?? 0,
    count: Number(raw[`mm_count_${index}`]) || 0,
    min: num(raw[`mm_min_${index}`]),
    max: num(raw[`mm_max_${index}`]),
  };
}

/**
 * Summaries of a table in several currencies: a number over its money is in
 * the display currency at today's rate, and says so; the currencies left
 * out for want of a rate are named once for all of them.
 */
export function labelConvertedSummaries<
  T extends { expression: string; resultType: string; value: unknown },
>(
  money: TableMoney | null,
  answer: { items: T[] },
): {
  items: Array<T & { currency?: string; convertedAtTodayRate?: boolean }>;
  missingRates?: string[];
} {
  if (!money) return answer;
  const overMoney = (expression: string) => {
    try {
      return collectFieldRefs(expression).some(key => money.keys.has(key));
    } catch {
      return false;
    }
  };
  const items = answer.items.map(item =>
    item.resultType === 'number' && typeof item.value === 'number' && overMoney(item.expression)
      ? { ...item, currency: money.currency, convertedAtTodayRate: true }
      : item,
  );
  return { items, ...(money.missing.length ? { missingRates: money.missing } : {}) };
}
