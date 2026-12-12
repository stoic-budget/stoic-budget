import type { SelectQueryBuilder } from 'typeorm';
import {
  type CustomTableColumn,
  CustomTableColumnType,
} from '../../../entities/custom-table-column.entity';
import type { CustomTableRow } from '../../../entities/custom-table-row.entity';
import type { CustomTableAggregateFn } from '../dto/list-custom-table-rows.dto';
import { collectFieldRefs, type Node, needsTableContext, parseFormula } from './formula-evaluator';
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

/** The formula columns with their expressions. */
export const formulaColumnsIn = (
  columns: Array<Pick<CustomTableColumn, 'key' | 'type' | 'config'>>,
): Array<{ key: string; expression: string }> =>
  columns
    .filter(
      c => c.type === CustomTableColumnType.FORMULA && typeof c.config?.expression === 'string',
    )
    .map(c => ({ key: c.key, expression: c.config?.expression as string }));

/** A row's currency code, upper case; '' when it has none. */
export const rowCodeOf = (row: Record<string, unknown>, codeKey: string): string =>
  typeof row[codeKey] === 'string' ? (row[codeKey] as string).trim().toUpperCase() : '';

/** Whether the rows carry more than one code; a row without one counts as a code of its own. */
export const mixesCurrencies = (rows: Array<Record<string, unknown>>, codeKey: string): boolean =>
  new Set(rows.map(row => rowCodeOf(row, codeKey))).size > 1;

/**
 * The money column a formula's value is a shape of, row by row, or null:
 * `[money]`, `-[money]`, `[money] ± n`, `[money] * n`, `n * [money]` or
 * `[money] / n`. Anything that brings in another column (`[amount] * [fx]`,
 * an IF, a function) is a plain number, never converted: the user may have
 * converted it already.
 */
function moneyShapeOf(node: Node, money: ReadonlyMap<string, string>): string | null {
  const isNumber = (other: Node) => other.kind === 'number';
  switch (node.kind) {
    case 'field':
      return money.get(node.key) ?? null;
    case 'unary':
      return moneyShapeOf(node.arg, money);
    case 'binary': {
      const left = moneyShapeOf(node.left, money);
      const right = moneyShapeOf(node.right, money);
      if (left && isNumber(node.right) && ['+', '-', '*', '/'].includes(node.op)) return left;
      if (right && isNumber(node.left) && ['+', '*'].includes(node.op)) return right;
      return null;
    }
    default:
      return null;
  }
}

/**
 * The columns whose cells are in their row's currency, each with the source
 * money column it is a shape of: the money the source fills, and a formula of
 * an unambiguous shape over it (see `moneyShapeOf`). A formula over the whole
 * table (SUM, RUNNING_SUM) is already in the display currency.
 */
export function moneyKeysOf(
  rowCurrency: RowCurrency,
  formulaColumns: Array<{ key: string; expression: string }>,
): Map<string, string> {
  const keys = new Map([...rowCurrency.money].map(key => [key, key]));
  // A formula over another money formula: repeat until nothing new is found.
  for (let changed = true; changed; ) {
    changed = false;
    for (const column of formulaColumns) {
      if (keys.has(column.key)) continue;
      try {
        const base = moneyShapeOf(parseFormula(column.expression), keys);
        if (base) {
          keys.set(column.key, base);
          changed = true;
        }
      } catch {
        // An invalid formula has no value to convert.
      }
    }
  }
  return keys;
}

/** Counts are not money: `SUM([amount]) / COUNT([amount])` is still an amount. */
const COUNTS = new Set(['COUNT', 'COUNTA', 'COUNTIF', 'ROW']);

/** Whether `node` carries an amount of money (outside counts). */
function carriesMoney(node: Node, money: ReadonlyMap<string, string>): boolean {
  switch (node.kind) {
    case 'field':
      return money.has(node.key);
    case 'unary':
    case 'percent':
      return carriesMoney(node.arg, money);
    case 'binary':
      return carriesMoney(node.left, money) || carriesMoney(node.right, money);
    case 'call':
      return !COUNTS.has(node.name) && node.args.some(arg => carriesMoney(arg, money));
    default:
      return false;
  }
}

/**
 * A formula that divides by money (`[amount] / SUM([amount])`, a share of the
 * total) is a ratio: no currency, whatever it divides (#648).
 */
export function isRatioOverMoney(node: Node, money: ReadonlyMap<string, string>): boolean {
  switch (node.kind) {
    case 'unary':
    case 'percent':
      return isRatioOverMoney(node.arg, money);
    case 'binary':
      return (
        (node.op === '/' && carriesMoney(node.right, money)) ||
        isRatioOverMoney(node.left, money) ||
        isRatioOverMoney(node.right, money)
      );
    case 'call':
      return node.args.some(arg => isRatioOverMoney(arg, money));
    default:
      return false;
  }
}

/** The formula columns that add money up over the table: their cells are in the display currency. */
export function convertedFormulaKeys(
  formulaColumns: Array<{ key: string; expression: string }>,
  money: ReadonlyMap<string, string>,
): string[] {
  return formulaColumns
    .filter(column => {
      try {
        return (
          !money.has(column.key) &&
          needsTableContext(column.expression) &&
          collectFieldRefs(column.expression).some(key => money.has(key)) &&
          !isRatioOverMoney(parseFormula(column.expression), money)
        );
      } catch {
        return false;
      }
    })
    .map(column => column.key);
}

/** How the evaluator adds money cells of a table whose rows are in several currencies. */
export interface TableMoney {
  /** Money columns, each with the source money column it is in. */
  keys: ReadonlyMap<string, string>;
  currency: string;
  /** The workspace day these rates were read on; a recalc stamps it, a later day finds it stale. */
  convertedOn?: string;
  /** `value`, a cell of `key` in `row`, in the display currency; null (left out) without a rate. */
  convert(row: Record<string, unknown>, key: string, value: number): number | null;
  /** Currencies left out so far, sorted. */
  readonly missing: string[];
}

/**
 * The evaluator's money for a table whose rows mix currencies (check
 * `mixesCurrencies` first). A row without a code is in its money column's
 * own currency (`currencyOf`), as its cell shows and the footer counts it.
 */
export function buildTableMoney(
  codeKey: string,
  keys: ReadonlyMap<string, string>,
  rates: TodayRates,
  currencyOf: (moneyKey: string) => string,
): TableMoney {
  const missing = new Set<string>();
  return {
    keys,
    currency: rates.currency,
    convert: (row, key, value) => {
      const code = rowCodeOf(row, codeKey) || currencyOf(keys.get(key) ?? key);
      const rate = rates.rateOf(code);
      if (rate === null) missing.add(code);
      return rate === null ? null : value * rate;
    },
    get missing() {
      return [...missing].sort();
    },
  };
}

/** A money column's own currency (from-source sets the first row's), else `fallback`. */
export function columnCurrencyOf(
  columns: Array<Pick<CustomTableColumn, 'key' | 'config'>>,
  key: string,
  fallback: string,
): string {
  const code = columns.find(column => column.key === key)?.config?.currency;
  return typeof code === 'string' && /^[A-Za-z]{3}$/.test(code) ? code.toUpperCase() : fallback;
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
  // One currency without a rate and the total is unknown: never the sum of the rest.
  if (!rated.length || left.length) return { value: null, missing: left };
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
  T extends { expression: string; resultType: string; value: unknown; error?: string | null },
>(
  money: TableMoney | null,
  answer: { items: T[] },
): {
  items: Array<T & { currency?: string; convertedAtTodayRate?: boolean; missingRates?: string[] }>;
  missingRates?: string[];
} {
  if (!money) return answer;
  const overMoney = (expression: string) => {
    try {
      return (
        collectFieldRefs(expression).some(key => money.keys.has(key)) &&
        !isRatioOverMoney(parseFormula(expression), money.keys)
      );
    } catch {
      return false;
    }
  };
  // The evaluator gives no figure while a currency has no rate; the item over money says which.
  const items = answer.items.map(item => {
    if (item.resultType !== 'number' || !overMoney(item.expression)) return item;
    if (typeof item.value === 'number') {
      return { ...item, currency: money.currency, convertedAtTodayRate: true };
    }
    // An errored formula is blamed on its error, not on a rate that is missing elsewhere.
    return item.value === null && !item.error && money.missing.length
      ? { ...item, missingRates: money.missing }
      : item;
  });
  return { items, ...(money.missing.length ? { missingRates: money.missing } : {}) };
}

/**
 * What a table's stored table-wide formula cells were converted into, kept in
 * its view settings by each recalc (#648): `mixed` false for a table in one
 * currency, whose cells hold no rate; otherwise the currency and the day.
 */
export interface ConversionStamp {
  mixed: boolean;
  currency?: string;
  date?: string;
}

export function readConversionStamp(viewSettings: unknown): ConversionStamp | null {
  const stamp = (viewSettings as { convertedAt?: unknown } | null)?.convertedAt;
  return stamp && typeof stamp === 'object' && typeof (stamp as ConversionStamp).mixed === 'boolean'
    ? (stamp as ConversionStamp)
    : null;
}
