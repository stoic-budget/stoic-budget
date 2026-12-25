import { type EntityManager, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { type Day, formatDay } from '../../contracts/money/day';
import { TaxReturn, TaxReturnStatus } from '../../entities/tax-return.entity';

/**
 * The days of the rows a delete took, from the snapshots its event kept: the row and its
 * mirror legs. Null when any of them has no date: the filed-period check cannot be made,
 * so the row is not put back.
 */
export function daysOfDeletedRows(event: { diff?: unknown; meta?: unknown }): string[] | null {
  const before = (event.diff as { before?: unknown } | null)?.before;
  const mirrors = (event.meta as { links?: { mirrors?: unknown } } | null)?.links?.mirrors;
  const days = [before, ...(Array.isArray(mirrors) ? mirrors : [])].map(row => {
    const date = (row as { transactionDate?: unknown } | null)?.transactionDate;
    const parsed = typeof date === 'string' || date instanceof Date ? new Date(date) : null;
    return parsed && !Number.isNaN(parsed.getTime()) ? formatDay(parsed) : null;
  });
  return days.every((day): day is Day => day !== null) ? days : null;
}

/** Whether a filed return of the workspace covers this day. */
export async function inFiledPeriod(
  manager: EntityManager,
  workspaceId: string,
  day: string,
): Promise<boolean> {
  return manager.exists(TaxReturn, {
    where: {
      workspaceId,
      status: TaxReturnStatus.FILED,
      periodStart: LessThanOrEqual(day),
      periodEnd: MoreThanOrEqual(day),
    },
  });
}
