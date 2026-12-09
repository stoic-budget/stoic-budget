import {
  type ColumnAggregateFn,
  collectFieldRefs,
  evaluateFormula,
  type FormulaValue,
  needsTableContext,
  type TableContext,
} from './formula-evaluator';
import type { TableMoney } from './money-totals';
import { guardUnknownCells, UNKNOWN, UnknownValueError } from './unknown-value';

/** Ровно то, что нужно вычислителю от колонки. */
export interface FormulaColumnLike {
  key: string;
  expression: string;
}

const numericOf = (raw: unknown): number | null => {
  if (raw === null || raw === undefined || raw === '') {
    return null;
  }
  if (typeof raw === 'boolean') {
    return raw ? 1 : 0;
  }
  const num = typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.').trim());
  return Number.isFinite(num) ? num : null;
};

const needsTableContextSafe = (expression: string): boolean => {
  try {
    return needsTableContext(expression);
  } catch {
    return false;
  }
};

const isBlank = (raw: unknown): boolean =>
  raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '');

/** Критерий SUMIF/COUNTIF: числа по значению, текст без учёта регистра, пусто = пусто. */
const matchesCriterion = (raw: unknown, criterion: FormulaValue): boolean => {
  if (isBlank(criterion)) {
    return isBlank(raw);
  }
  const a = numericOf(raw);
  const b = numericOf(criterion);
  if (a !== null && b !== null) {
    return a === b;
  }
  return (
    String(raw ?? '')
      .trim()
      .toLowerCase() === String(criterion).trim().toLowerCase()
  );
};

/**
 * Формула, ссылающаяся на другую формулу, считается после неё. Ссылка внутри
 * PREV зависимости не создаёт: она смотрит на уже посчитанную строку выше.
 */
export function orderFormulaColumns<T extends FormulaColumnLike>(columns: T[]): T[] {
  const byKey = new Map(columns.map(col => [col.key, col]));
  const refs = new Map<string, string[]>();
  for (const col of columns) {
    let deps: string[] = [];
    try {
      deps = collectFieldRefs(col.expression, { excludePrev: true }).filter(
        key => key !== col.key && byKey.has(key),
      );
    } catch {
      deps = [];
    }
    refs.set(col.key, deps);
  }
  const ordered: T[] = [];
  const done = new Set<string>();
  const visiting = new Set<string>();
  const visit = (col: T): void => {
    if (done.has(col.key) || visiting.has(col.key)) {
      return;
    }
    visiting.add(col.key);
    for (const dep of refs.get(col.key) ?? []) {
      const target = byKey.get(dep);
      if (target) {
        visit(target);
      }
    }
    visiting.delete(col.key);
    done.add(col.key);
    ordered.push(col);
  };
  for (const col of columns) {
    visit(col);
  }
  return ordered;
}

/**
 * Считает формульные колонки над всей таблицей: строки в порядке отображения,
 * колонки в порядке зависимостей. Даёт TableContext для итогов по колонке,
 * предыдущей строки и нарастающих сумм; кеши сбрасываются после каждой колонки,
 * потому что её значения могли войти в чужие итоги.
 */
export class TableEvaluator {
  private aggregates = new Map<string, FormulaValue | typeof UNKNOWN>();
  private prefixSums = new Map<string, Array<number | null>>();
  /** Per formula column, the rows whose figure is unknown (it read an unknown total). */
  private unknownCells = new Map<string, Set<Record<string, unknown>>>();
  private sawUnknown = false;

  /**
   * `money`: for a table whose rows are in several currencies, how its money
   * cells convert before they are added (#648). Without it, numbers add as is.
   */
  constructor(
    readonly rows: Array<Record<string, unknown>>,
    readonly money: TableMoney | null = null,
    private readonly today?: string,
  ) {}

  private clearCaches(): void {
    this.aggregates.clear();
    this.prefixSums.clear();
  }

  /** A cell as a number to add: money in the display currency, null when left out. */
  private addend(row: Record<string, unknown>, key: string): number | null {
    const num = numericOf(row[key]);
    return num !== null && this.money?.keys.has(key) ? this.money.convert(row, key, num) : num;
  }

  /** The numbers to add; null once one money cell has no rate, so no figure is a smaller sum. */
  private numbers(key: string, rows = this.rows): number[] | null {
    const values: number[] = [];
    for (const row of rows) {
      const num = this.addend(row, key);
      if (num !== null) {
        values.push(num);
      } else if (numericOf(row[key]) !== null) {
        return null;
      }
    }
    return values;
  }

  /** A column total; null when it is unknown too (a rate is missing), see `contextFor`. */
  /** True when the total has no figure for want of a rate, as opposed to an empty column. */
  isUnknown(fn: ColumnAggregateFn, key: string): boolean {
    return this.aggregateOrUnknown(fn, key) === UNKNOWN;
  }

  aggregate(fn: ColumnAggregateFn, key: string): FormulaValue {
    const value = this.aggregateOrUnknown(fn, key);
    return value === UNKNOWN ? null : value;
  }

  private hasUnknown(key: string, rows: Array<Record<string, unknown>>): boolean {
    const cells = this.unknownCells.get(key);
    return !!cells && rows.some(row => cells.has(row));
  }

  private aggregateOrUnknown(fn: ColumnAggregateFn, key: string): FormulaValue | typeof UNKNOWN {
    const cacheKey = `${fn}|${key}`;
    const cached = this.aggregates.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }
    let value: FormulaValue | typeof UNKNOWN = null;
    if (this.hasUnknown(key, this.rows)) {
      value = UNKNOWN;
    } else if (fn === 'counta') {
      value = this.rows.filter(row => !isBlank(row[key])).length;
    } else if (fn === 'count') {
      // How many amounts there are does not depend on their rates.
      value = this.rows.filter(row => numericOf(row[key]) !== null).length;
    } else {
      const values = this.numbers(key);
      if (!values) {
        value = UNKNOWN;
      } else if (values.length) {
        const sum = values.reduce((a, b) => a + b, 0);
        value =
          fn === 'sum'
            ? sum
            : fn === 'avg'
              ? sum / values.length
              : fn === 'min'
                ? Math.min(...values)
                : Math.max(...values);
      }
    }
    this.aggregates.set(cacheKey, value);
    return value;
  }

  private conditionalOrUnknown(
    fn: 'sumif' | 'countif' | 'averageif',
    key: string | null,
    criteriaKey: string,
    criterion: FormulaValue,
  ): FormulaValue | typeof UNKNOWN {
    const cacheKey = `${fn}|${key ?? ''}|${criteriaKey}|${JSON.stringify(criterion)}`;
    const cached = this.aggregates.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }
    const matched = this.rows.filter(row => matchesCriterion(row[criteriaKey], criterion));
    let value: FormulaValue | typeof UNKNOWN = null;
    if (this.hasUnknown(criteriaKey, this.rows) || (key && this.hasUnknown(key, matched))) {
      // Which rows match, or what they hold, is not known.
      value = UNKNOWN;
    } else if (fn === 'countif') {
      value = matched.length;
    } else if (key) {
      const values = this.numbers(key, matched);
      const sum = values?.reduce((a, b) => a + b, 0) ?? 0;
      value = !values ? UNKNOWN : fn === 'sumif' ? sum : values.length ? sum / values.length : null;
    }
    this.aggregates.set(cacheKey, value);
    return value;
  }

  /** A running figure; `UNKNOWN` from the first cell that has no rate or is itself unknown. */
  private runningSum(key: string, index: number): number | typeof UNKNOWN | null {
    let prefix = this.prefixSums.get(key);
    if (!prefix) {
      prefix = [];
      let total: number | null = 0;
      for (const row of this.rows) {
        const addend = this.addend(row, key);
        // From the first money cell without a rate on, the running figure is unknown.
        total =
          total === null ||
          this.hasUnknown(key, [row]) ||
          (addend === null && numericOf(row[key]) !== null)
            ? null
            : total + (addend ?? 0);
        prefix.push(total);
      }
      this.prefixSums.set(key, prefix);
    }
    return prefix[index] === null ? UNKNOWN : (prefix[index] ?? null);
  }

  /** Unknown figures are not values: reading one stops the formula (see `unknown-value.ts`). */
  private readUnknown = (): never => {
    this.sawUnknown = true;
    throw new UnknownValueError();
  };

  private known<T>(value: T | typeof UNKNOWN): T {
    return value === UNKNOWN ? this.readUnknown() : value;
  }

  private contextAt(
    prev: Record<string, unknown> | null,
    index: number,
    rowIndex: number,
  ): TableContext {
    return {
      aggregate: (fn, key) => this.known(this.aggregateOrUnknown(fn, key)),
      conditional: (fn, key, criteriaKey, criterion) =>
        this.known(this.conditionalOrUnknown(fn, key, criteriaKey, criterion)),
      prev,
      runningSum: key => this.known(this.runningSum(key, index)),
      rowIndex,
      today: this.today,
    };
  }

  /** Контекст строки с индексом `index` (с нуля). */
  contextFor(index: number): TableContext {
    return this.contextAt(index > 0 ? this.rows[index - 1] : null, index, index + 1);
  }

  /** Контекст сводки под таблицей: строки нет, нарастающий итог равен полному. */
  summaryContext(): TableContext {
    return this.contextAt(null, this.rows.length - 1, 0);
  }

  /** Заполняет одну формульную колонку во всех строках, сверху вниз. */
  computeColumn(column: FormulaColumnLike): void {
    // Over the table in several currencies, the row's own money joins the
    // table's in the display currency: [amount] / SUM([amount]) adds up to 1 (#648).
    const inDisplay = this.money && needsTableContextSafe(column.expression);
    const unknown = new Set<Record<string, unknown>>();
    this.unknownCells.delete(column.key);
    for (let index = 0; index < this.rows.length; index += 1) {
      // Нарастающие суммы по этой же колонке пересчитываются от строки к строке.
      this.prefixSums.delete(column.key);
      const context = this.contextFor(index);
      this.sawUnknown = false;
      this.rows[index][column.key] = evaluateFormula(
        column.expression,
        this.viewOf(this.rows[index], !!inDisplay),
        // PREV([amount]) too: the previous row's money in the display currency.
        context.prev ? { ...context, prev: this.viewOf(context.prev, !!inDisplay) } : context,
      );
      if (this.sawUnknown) unknown.add(this.rows[index]);
    }
    if (unknown.size) this.unknownCells.set(column.key, unknown);
    this.clearCaches();
  }

  /**
   * A row as a formula reads it: money in the display currency when asked, and a
   * cell with no rate, or a formula cell that was unknown, throws when read.
   */
  private viewOf(row: Record<string, unknown>, inDisplay: boolean): Record<string, unknown> {
    const shown = inDisplay ? { ...row } : row;
    const lost = new Set<string>();
    for (const key of inDisplay ? (this.money?.keys.keys() ?? []) : []) {
      if (numericOf(row[key]) === null) continue;
      shown[key] = this.addend(row, key);
      if (shown[key] === null) lost.add(key);
    }
    if (!lost.size && !this.unknownCells.size) return shown;
    return guardUnknownCells(
      shown,
      key => lost.has(key) || !!this.unknownCells.get(key)?.has(row),
      this.readUnknown,
    );
  }

  computeAll(columns: FormulaColumnLike[]): void {
    for (const column of orderFormulaColumns(columns)) {
      this.computeColumn(column);
    }
  }
}
