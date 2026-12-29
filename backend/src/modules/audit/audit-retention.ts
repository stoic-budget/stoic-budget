import type { DeleteResult, Repository } from 'typeorm';
import type { AuditEvent } from '../../entities/audit-event.entity';
import { linkEntryInUseSql } from '../transactions/services/reimbursement-category';

/**
 * Deletes the audit events older than `cutoff`, except a link's entry about a
 * repayment's category while the link stands: without it, Unlink or deleting the
 * expense would leave the repayment under the expense's category (#1849).
 */
export function deleteExpiredAuditEvents(
  repository: Repository<AuditEvent>,
  cutoff: Date,
): Promise<DeleteResult> {
  return repository
    .createQueryBuilder()
    .delete()
    .where('created_at < :cutoff', { cutoff })
    .andWhere(`${linkEntryInUseSql('audit_events')} IS NOT TRUE`)
    .execute();
}
