import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import { type AuditEvent, EntityType } from '../../../entities/audit-event.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { WorkspaceMember } from '../../../entities/workspace-member.entity';
import { AuditService } from '../../audit/audit.service';
import { RollbackService } from '../../audit/rollback/rollback.service';
import { currentTagIds, tagSetKey } from '../helpers/tag-set-restore';
import { editUndoBody } from '../helpers/transaction-undo-update';
import { TransactionsService } from '../transactions.service';

/**
 * Undo of a transaction edit from the activity log. It puts back what that edit
 * changed through the ordinary update, so it meets every check a hand edit
 * meets (tax lock, adjustments, privacy, the workspace's own categories and
 * accounts), recounts the tax and the reports, and is audited like any edit.
 * Registered with the audit module's rollback, which this module depends on.
 */
@Injectable()
export class TransactionActivityUndoService implements OnModuleInit {
  constructor(
    private readonly rollbackService: RollbackService,
    private readonly auditService: AuditService,
    private readonly transactionsService: TransactionsService,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(WorkspaceMember)
    private readonly memberRepository: Repository<WorkspaceMember>,
  ) {}

  onModuleInit(): void {
    this.rollbackService.handleTransactionEdits((event, userId) => this.undo(event, userId));
  }

  /** False when the edit cannot be put back whole; a refused check throws as in a hand edit. */
  async undo(event: AuditEvent, userId: string): Promise<boolean> {
    const workspaceId = event.workspaceId;
    if (!workspaceId) {
      return false;
    }
    // One undo of a row at a time: the second one then finds the row moved on.
    return this.transactionRepository.manager.transaction(async manager => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `transaction-undo:${event.entityId}`,
      ]);
      const member = await this.memberRepository.findOne({
        where: { userId, workspaceId },
        select: { id: true },
      });
      const viewerMemberId = member?.id ?? null;
      const row = await this.transactionsService.findOne(event.entityId, workspaceId);
      // Someone else's private row: its changes are theirs, as in the row's History.
      if (!canReadPrivate(row, viewerMemberId)) {
        return false;
      }
      const events = await this.auditService.findEventsByEntity(
        EntityType.TRANSACTION,
        row.id,
        workspaceId,
      );
      const tags = tagSetKey(await currentTagIds(manager, row.id));
      const body = editUndoBody(events, event.id, row, tags);
      if (!body) {
        return false;
      }
      await this.transactionsService.update(
        row.id,
        workspaceId,
        userId,
        body,
        null,
        viewerMemberId,
      );
      return true;
    });
  }
}
