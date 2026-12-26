import type { Repository, SelectQueryBuilder } from 'typeorm';
import { toEnum } from '../../common/effect/to-enum';
import { withoutNulls } from '../../common/effect/without-nulls';
import { toDay } from '../../common/recurrence/date-only';
import { clockToday } from '../../common/utils/workspace-clock.util';
import type { FilterPayablesBody, UpdatePayableBody } from '../../contracts';
import {
  type Payable,
  PayableDirection,
  PayableSource,
  PayableStatus,
} from '../../entities/payable.entity';
import { overdueSql, reopenedStatusOf } from './payable-money';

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

/**
 * The columns an edit changes: only what it sends, never a field blanked by `undefined`. A due date
 * moved past `today` (the workspace's day) takes a stored "overdue" back to open (#1753).
 */
export function updatePatchOf(
  dto: UpdatePayableBody,
  current: Payable,
  today: string,
): Partial<Payable> {
  const nextStatus = toEnum(PayableStatus, dto.status) ?? current.status;
  const willBePaid = nextStatus === PayableStatus.PAID;

  const { tagIds: _tagIds, recurrence: _rule, dueDate: _dueDate, ...columns } = dto;
  const patch: Partial<Payable> = {
    ...withoutNulls(columns),
    direction: toEnum(PayableDirection, dto.direction) ?? undefined,
    status: toEnum(PayableStatus, dto.status) ?? undefined,
    source: toEnum(PayableSource, dto.source) ?? undefined,
    ...dueDateEdit(dto.dueDate, current.dueDate),
    linkedTransactionId:
      dto.linkedTransactionId === undefined ? undefined : dto.linkedTransactionId,
    comment: dto.comment === undefined ? undefined : dto.comment,
    statementId: dto.statementId === undefined ? undefined : dto.statementId,
    paidAt: willBePaid ? current.paidAt || new Date() : null,
  };
  // Left out, not set to undefined: `Object.assign` would blank the field on
  // the entity, and the saved payable answered without its direction or status.
  const sent = Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  ) as Partial<Payable>;
  const status = sent.status ?? current.status;
  const reopened = reopenedStatusOf({ ...current, ...sent, status }, today);
  return reopened === status ? sent : { ...sent, status: reopened };
}

/**
 * Each open status as a row shows it: never past its due date, and a bill stored as overdue whose
 * day has not come (its date moved, or it has none) is open again, part paid if money came in.
 * So every bill is under exactly one status (#1753).
 */
const OPEN_STATUS_SQL: Record<string, string> = {
  [PayableStatus.TO_PAY]: `(payable.status = '${PayableStatus.TO_PAY}'
    OR (payable.status = '${PayableStatus.OVERDUE}' AND COALESCE(payable.paid_amount, 0) <= 0))`,
  [PayableStatus.PARTIALLY_PAID]: `(payable.status = '${PayableStatus.PARTIALLY_PAID}'
    OR (payable.status = '${PayableStatus.OVERDUE}' AND payable.paid_amount > 0))`,
  [PayableStatus.SCHEDULED]: `payable.status = '${PayableStatus.SCHEDULED}'`,
};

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
  // Asking for Archived is asking to see them; it found nothing before (#1753).
  if (!filters.includeArchived && filters.status !== PayableStatus.ARCHIVED) {
    queryBuilder.andWhere('payable.status != :archivedStatus', {
      archivedStatus: PayableStatus.ARCHIVED,
    });
  }

  if (filters.status === PayableStatus.OVERDUE) {
    queryBuilder.andWhere(overdueSql('payable', ':today'), { today });
  } else if (filters.status && OPEN_STATUS_SQL[filters.status]) {
    queryBuilder.andWhere(
      `${OPEN_STATUS_SQL[filters.status]} AND NOT ${overdueSql('payable', ':today')}`,
      { today },
    );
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
