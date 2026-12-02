import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThanOrEqual, Not, type Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { ensureCanEdit } from '../../../common/utils/ensure-can-edit.util';
import { STANDARD_WORKSPACE } from '../../../common/workspaces/version-workspaces';
import { ActorType, AuditAction, EntityType } from '../../../entities/audit-event.entity';
import { Receipt } from '../../../entities/receipt.entity';
import { WorkspaceMember } from '../../../entities/workspace-member.entity';
import { AuditService } from '../../audit/audit.service';
import { removeReceiptFiles } from '../receipt-purge-files';
import { isBeingRestored } from '../receipt-trash';

const BATCH = 100;

/**
 * A receipt in the trash deleted for good (#649): its row (tags go with it by
 * foreign key) and its files. The row's lock makes a restore, a second delete and
 * the nightly purge at the same moment wait and then find it gone or restored.
 */
@Injectable()
export class ReceiptPurgeService {
  private readonly logger = new Logger(ReceiptPurgeService.name);

  constructor(
    @InjectRepository(Receipt)
    private readonly receiptRepository: Repository<Receipt>,
    @InjectRepository(WorkspaceMember)
    private readonly memberRepository: Repository<WorkspaceMember>,
    private readonly auditService: AuditService,
  ) {}

  /** `userId` null is the nightly purge, which acts for the workspace and not as a member. */
  async purge(id: string, workspaceId: string, userId: string | null): Promise<void> {
    if (userId) await this.assertMayEdit(workspaceId, userId);
    const paths = await this.receiptRepository.manager.transaction(async manager => {
      const receipts = manager.getRepository(Receipt);
      const locked = await receipts.findOne({
        where: { id, workspaceId },
        withDeleted: true,
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) throw new NotFoundException(appError('RECEIPT_NOT_FOUND'));
      if (!locked.deletedAt) throw new ConflictException(appError('RECEIPT_NOT_IN_TRASH'));
      // A restore works on it (it is still in the trash until the restore is done).
      if (isBeingRestored(locked)) {
        throw new ConflictException(appError('RECEIPT_RESTORE_IN_PROGRESS'));
      }
      await receipts.delete({ id, workspaceId });
      return locked.attachmentPaths ?? [];
    });
    // Only once the row is gone and committed: a failed delete keeps the files.
    const filesRemoved = await removeReceiptFiles(
      this.receiptRepository.manager,
      paths,
      this.logger,
    );
    await this.recordAudit(id, workspaceId, userId, filesRemoved);
  }

  /** Empties the workspace's trash; a receipt that goes meanwhile (restored, purged) is skipped. */
  async purgeAll(workspaceId: string, userId: string): Promise<number> {
    await this.assertMayEdit(workspaceId, userId);
    let purged = 0;
    const skipped: string[] = [];
    for (;;) {
      const batch = await this.receiptRepository.find({
        where: {
          workspaceId,
          deletedAt: Not(IsNull()),
          ...(skipped.length > 0 ? { id: Not(In(skipped)) } : {}),
        },
        withDeleted: true,
        select: { id: true },
        order: { deletedAt: 'ASC', id: 'ASC' },
        take: BATCH,
      });
      if (batch.length === 0) return purged;
      for (const { id } of batch) {
        if (await this.tryPurge(id, workspaceId, userId)) purged += 1;
        else skipped.push(id);
      }
    }
  }

  /** The nightly purge: receipts trashed before `cutoff`, in batches, each in its own transaction. */
  async purgeExpired(cutoff: Date): Promise<number> {
    let purged = 0;
    const skipped: string[] = [];
    for (;;) {
      const batch = await this.receiptRepository.find({
        // A past version's trash is part of the copy and stays as it was.
        where: {
          deletedAt: LessThanOrEqual(cutoff),
          workspace: STANDARD_WORKSPACE,
          ...(skipped.length > 0 ? { id: Not(In(skipped)) } : {}),
        },
        withDeleted: true,
        select: { id: true, workspaceId: true, deletedAt: true },
        order: { deletedAt: 'ASC', id: 'ASC' },
        take: BATCH,
      });
      if (batch.length === 0) return purged;
      for (const receipt of batch) {
        if (await this.tryPurge(receipt.id, receipt.workspaceId, null)) purged += 1;
        else skipped.push(receipt.id);
      }
    }
  }

  /** False when it is already gone or was restored meanwhile; a real failure is logged and skipped too. */
  private async tryPurge(id: string, workspaceId: string, userId: string | null): Promise<boolean> {
    try {
      await this.purge(id, workspaceId, userId);
      return true;
    } catch (error) {
      if (!(error instanceof NotFoundException || error instanceof ConflictException)) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(`Failed to purge trashed receipt ${id}: ${message}`);
      }
      return false;
    }
  }

  private assertMayEdit(workspaceId: string, userId: string) {
    return ensureCanEdit(
      this.memberRepository,
      workspaceId,
      userId,
      'canEditStatements',
      'STATEMENTS_EDIT_FORBIDDEN',
    );
  }

  /** Nothing about the receipt (no subject, vendor or amount) goes into the trail. */
  private async recordAudit(
    id: string,
    workspaceId: string,
    userId: string | null,
    filesRemoved: number,
  ) {
    try {
      await this.auditService.createEvent({
        workspaceId,
        actorType: userId ? ActorType.USER : ActorType.SYSTEM,
        actorId: userId,
        entityType: EntityType.RECEIPT,
        entityId: id,
        action: AuditAction.DELETE,
        diff: null,
        meta: { source: userId ? 'permanent' : 'trash-purge', filesRemoved },
        isUndoable: false,
      });
    } catch (error) {
      this.logger.warn(`Audit entry for purged receipt ${id} failed: ${String(error)}`);
    }
  }
}
