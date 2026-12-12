import type { Repository } from 'typeorm';
import { clockToday } from '../../../common/utils/workspace-clock.util';
import { formatDay } from '../../../contracts/money/day';
import { CustomTable } from '../../../entities/custom-table.entity';
import type { ColumnAggregateFn, FormulaValue } from './formula-evaluator';

/**
 * Что формула знает о таблице целиком. Без контекста (старые вызовы,
 * одиночный предпросмотр) табличные функции честно дают null.
 */
export interface TableContext {
  /** Итог по колонке над всеми строками таблицы. */
  aggregate(fn: ColumnAggregateFn, key: string): FormulaValue;
  /** SUMIF/COUNTIF/AVERAGEIF: итог по колонке `key` там, где `criteriaKey` равен критерию. */
  conditional(
    fn: 'sumif' | 'countif' | 'averageif',
    key: string | null,
    criteriaKey: string,
    criterion: FormulaValue,
  ): FormulaValue;
  /** Данные предыдущей по порядку строки; null для первой. */
  prev: Record<string, unknown> | null;
  /** Сумма колонки от первой строки до текущей включительно. */
  runningSum(key: string): number | null;
  /** Номер текущей строки по порядку, с единицы. */
  rowIndex: number;
  /** The workspace's today, for TODAY(). */
  today?: string;
}

let current: string | undefined;

/** Evaluation is synchronous, so the day holds for exactly the formulas run inside. */
export function withFormulaToday<T>(today: string | undefined, run: () => T): T {
  const outer = current;
  current = today ?? outer;
  try {
    return run();
  } finally {
    current = outer;
  }
}

export const formulaToday = (): string => current ?? formatDay(new Date());

/** Today on the calendar of the workspace a table belongs to; UTC when it cannot be read. */
export async function tableToday(
  repository: { manager?: Repository<CustomTable>['manager'] },
  tableId: string,
): Promise<string> {
  const table = await repository.manager
    ?.getRepository?.(CustomTable)
    ?.findOne({ where: { id: tableId }, select: { id: true, workspaceId: true } })
    .catch(() => null);
  return table ? clockToday(repository, table.workspaceId) : formatDay(new Date());
}
