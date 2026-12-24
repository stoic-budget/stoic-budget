import type { Repository } from 'typeorm';
import { keepByOwnDay } from '../../common/utils/workspace-clock.util';
import { notInVersionWorkspace } from '../../common/workspaces/version-workspaces';
import { addDays, formatDay } from '../../contracts/money/day';
import { type Payable, PayableDirection, PayableStatus } from '../../entities/payable.entity';
import { toDateString } from './payable-money';

/** Across workspaces, for the daily sweep; a past version keeps the statuses it was copied with. */
export async function findOverdue(repository: Repository<Payable>): Promise<Payable[]> {
  const rows = await repository
    .createQueryBuilder('payable')
    .where('payable.deletedAt IS NULL')
    .andWhere(notInVersionWorkspace('payable.workspaceId'))
    .andWhere('payable.status IN (:...statuses)', {
      statuses: [PayableStatus.TO_PAY, PayableStatus.SCHEDULED],
    })
    .andWhere('payable.dueDate < :today', { today: addDays(formatDay(new Date()), 1) })
    .getMany();
  return keepByOwnDay(repository, rows, (row, today) => toDateString(row.dueDate as Date) < today);
}

/**
 * Payables only: receivable reminders need their own wording ("chase the customer").
 * A partly paid bill still owes the rest by its day, so it is reminded too.
 */
export async function findDueSoon(repository: Repository<Payable>): Promise<Payable[]> {
  const utcToday = formatDay(new Date());
  const rows = await repository
    .createQueryBuilder('payable')
    .where('payable.deletedAt IS NULL')
    .andWhere(notInVersionWorkspace('payable.workspaceId'))
    .andWhere('payable.direction = :direction', { direction: PayableDirection.PAYABLE })
    .andWhere('payable.status IN (:...statuses)', {
      statuses: [PayableStatus.TO_PAY, PayableStatus.SCHEDULED, PayableStatus.PARTIALLY_PAID],
    })
    .andWhere('payable.dueSoonNotifiedAt IS NULL')
    // A bill set to partly paid by hand with nothing left owes no reminder.
    .andWhere('(payable.status <> :partly OR payable.amount > payable.paidAmount)', {
      partly: PayableStatus.PARTIALLY_PAID,
    })
    // Each bill's own reminder lead, from the earliest "today" anywhere to the latest plus its lead.
    .andWhere(
      'payable.dueDate >= :from AND payable.dueDate <= CAST(:to AS date) + payable.remindDaysBefore',
    )
    .setParameter('from', addDays(utcToday, -1))
    .setParameter('to', addDays(utcToday, 1))
    .getMany();
  return keepByOwnDay(repository, rows, (row, today) => {
    const due = toDateString(row.dueDate as Date);
    return due >= today && due <= addDays(today, row.remindDaysBefore ?? 0);
  });
}
