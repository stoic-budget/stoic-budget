import type { Repository, SelectQueryBuilder } from 'typeorm';
import { toDay } from '../../common/recurrence/date-only';
import { clockToday } from '../../common/utils/workspace-clock.util';
import type { FilterPayablesBody } from '../../contracts';
import { type Payable, PayableDirection, PayableStatus } from '../../entities/payable.entity';
import { overdueSql } from './payable-money';

/** A date from a request or a row; a bare day is read as UTC midnight, an invalid one as null. */
export function parsePayableDate(value?: string | Date | null): Date | null {
  if (!value) {
    return null;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  const normalized = value.length <= 10 ? `${value}T00:00:00.000Z` : value;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * The due date an edit sets, if it sends one. A new day earns a new due-soon
 * reminder; the edit form sends the whole bill back, so the same day keeps it.
 */
export function dueDateEdit(
  value: string | null | undefined,
  current: Date | null,
): Pick<Partial<Payable>, 'dueDate' | 'dueSoonNotifiedAt'> {
  if (value === undefined) {
    return {};
  }
  const dueDate = parsePayableDate(value);
  const day = (date: Date | null) => (date ? toDay(date) : null);
  return day(dueDate) === day(current) ? { dueDate } : { dueDate, dueSoonNotifiedAt: null };
}

/** The stored statuses an open bill can have; past its due date any of them reads as overdue. */
const OPEN_STATUSES: string[] = [
  PayableStatus.TO_PAY,
  PayableStatus.SCHEDULED,
  PayableStatus.PARTIALLY_PAID,
];

/**
 * Narrows the payables list query (`payable` alias) to the filters of the list and export.
 * `today` is the workspace's day: the status filter files a bill where its row shows it,
 * overdue from its due date on, not from the morning sweep (#1753).
 */
function applyPayableFilters(
  queryBuilder: SelectQueryBuilder<Payable>,
  filters: FilterPayablesBody,
  today: string,
): SelectQueryBuilder<Payable> {
  if (!filters.includeArchived) {
    queryBuilder.andWhere('payable.status != :archivedStatus', {
      archivedStatus: PayableStatus.ARCHIVED,
    });
  }

  if (filters.status === PayableStatus.OVERDUE) {
    queryBuilder.andWhere(overdueSql('payable', ':today'), { today });
  } else if (filters.status && OPEN_STATUSES.includes(filters.status)) {
    queryBuilder.andWhere(`payable.status = :status AND NOT ${overdueSql('payable', ':today')}`, {
      status: filters.status,
      today,
    });
  } else if (filters.status) {
    queryBuilder.andWhere('payable.status = :status', { status: filters.status });
  }

  if (filters.source) {
    queryBuilder.andWhere('payable.source = :source', { source: filters.source });
  }

  if (filters.tagId) {
    queryBuilder.andWhere(
      'EXISTS (SELECT 1 FROM payable_tags pt WHERE pt.payable_id = payable.id AND pt.tag_id = :tagId)',
      { tagId: filters.tagId },
    );
  }

  if (filters.search) {
    queryBuilder.andWhere(
      "(LOWER(payable.vendor) LIKE :search OR LOWER(COALESCE(payable.comment, '')) LIKE :search)",
      {
        search: `%${filters.search.toLowerCase()}%`,
      },
    );
  }

  if (filters.minAmount !== undefined) {
    queryBuilder.andWhere('payable.amount >= :minAmount', { minAmount: filters.minAmount });
  }

  if (filters.maxAmount !== undefined) {
    queryBuilder.andWhere('payable.amount <= :maxAmount', { maxAmount: filters.maxAmount });
  }

  const dueDateFrom = parsePayableDate(filters.dueDateFrom);
  const dueDateTo = parsePayableDate(filters.dueDateTo);
  if (dueDateFrom && dueDateTo) {
    queryBuilder.andWhere('payable.dueDate BETWEEN :dueDateFrom AND :dueDateTo', {
      dueDateFrom,
      dueDateTo,
    });
  } else if (dueDateFrom) {
    queryBuilder.andWhere('payable.dueDate >= :dueDateFrom', { dueDateFrom });
  } else if (dueDateTo) {
    queryBuilder.andWhere('payable.dueDate <= :dueDateTo', { dueDateTo });
  }

  return queryBuilder;
}

/** A workspace's live bills of one direction (payables unless asked), narrowed to the filters. */
export async function filteredPayables(
  repository: Repository<Payable>,
  workspaceId: string,
  filters: FilterPayablesBody,
): Promise<SelectQueryBuilder<Payable>> {
  const queryBuilder = repository
    .createQueryBuilder('payable')
    .where('payable.workspaceId = :workspaceId', { workspaceId })
    .andWhere('payable.deletedAt IS NULL')
    .andWhere('payable.direction = :direction', {
      direction: filters.direction || PayableDirection.PAYABLE,
    });
  return applyPayableFilters(queryBuilder, filters, await clockToday(repository, workspaceId));
}
