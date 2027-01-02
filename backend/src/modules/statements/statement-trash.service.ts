import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Cache } from 'cache-manager';
import type { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { FileStorageService } from '../../common/services/file-storage.service';
import { assertRepaymentsUnlocked, assertRowsRemovable } from '../../common/utils/tax-lock.util';
import { WorkspaceMember } from '../../entities';
import { ActorType, AuditAction, EntityType, Severity } from '../../entities/audit-event.entity';
import { Statement } from '../../entities/statement.entity';
import { Transaction } from '../../entities/transaction.entity';
import { AuditService } from '../audit/audit.service';
import type { DataDeletedEvent } from '../notifications/events/notification-events';
import { STATEMENTS_RESTORED } from '../parsing/statements-restored.event';
import { deletePromotingCopies } from '../transactions/helpers/promote-copies';
import { sendReceiptsBackToReview } from '../transactions/helpers/receipts-on-deleted-rows';
import { putBackRepaymentsOf } from '../transactions/helpers/repayments-on-delete';
import { lockRestore } from '../transactions/helpers/restore-look-alikes';
import {
  copiesElsewhere,
  handOverCopies,
  setAsideStatementRows,
  takeBackStatementRows,
} from '../transactions/helpers/take-back-rows';
import { lockDeleteClosure } from '../transactions/helpers/transaction-delete-links';
import { writeTrashState } from './helpers/trash-state';
import { ensureCanModifyStatement } from './statement-access';
import { removeStatementFile } from './statement-file-removal.util';

/**
 * A document's way out and back: into the trash (its rows drop out of every
 * total), out of it again, or deleted for good with its rows and file. A row
 * on a filed tax return keeps its document where it is.
 */
@Injectable()
export class StatementTrashService {
  private readonly logger = new Logger(StatementTrashService.name);

  constructor(
    @InjectRepository(Statement)
    private readonly statementRepository: Repository<Statement>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(WorkspaceMember)
    private readonly workspaceMemberRepository: Repository<WorkspaceMember>,
    private readonly fileStorageService: FileStorageService,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
    private readonly auditService: AuditService,
    private readonly eventEmitter?: EventEmitter2,
  ) {}

  async trash(statement: Statement, userId: string, workspaceId: string): Promise<Statement> {
    await ensureCanModifyStatement(this.workspaceMemberRepository, statement, userId, workspaceId);
    // A trashed statement's rows drop out of every total, including the
    // filed return they were reported on.
    const rows = { statementId: statement.id, workspaceId };
    await assertRowsRemovable(this.transactionRepository, rows);
    // Nor while a repayment of its rows is: the purge would have to move it (#1849).
    await assertRepaymentsUnlocked(this.transactionRepository, rows);

    // Mark as deleted (soft delete); its copies elsewhere count meanwhile.
    const beforeState = { ...statement };
    statement.deletedAt = new Date();
    await this.statementRepository.manager.transaction(async manager => {
      await setAsideStatementRows(manager, workspaceId, [statement.id]);
      await writeTrashState(manager, statement);
    });

    // Audit: record statement deletion with before snapshot.
    await this.auditService.createEvent({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.STATEMENT,
      entityId: statement.id,
      action: AuditAction.DELETE,
      diff: { before: beforeState, after: null },
      meta: {
        fileName: statement.fileName,
        source: 'trash',
      },
      isUndoable: true,
    });

    this.eventEmitter?.emit('data.deleted', {
      workspaceId,
      actorId: userId,
      actorName: statement.user?.name || statement.user?.email || 'User',
      entityType: 'statement',
      entityLabel: statement.fileName,
      count: 1,
    } satisfies DataDeletedEvent);

    return statement;
  }

  /**
   * Deletes a statement for good: its rows, the file once nothing else reads
   * it, and the statement. `fromTrash` refuses one that is no longer in the
   * trash (restored meanwhile); `system` is the nightly purge, which acts for
   * the workspace and not as the uploader, whose rights may have changed.
   */
  async permanentDelete(
    id: string,
    userId: string,
    workspaceId: string,
    options: { fromTrash?: boolean; system?: boolean } = {},
  ): Promise<void> {
    const statement = await this.statementRepository.findOne({
      where: { id, workspaceId },
      relations: {
        user: true,
      },
    });

    if (!statement) {
      throw new NotFoundException(appError('STATEMENT_NOT_FOUND'));
    }
    if (!options.system) {
      await ensureCanModifyStatement(
        this.workspaceMemberRepository,
        statement,
        userId,
        workspaceId,
      );
    }

    // One transaction with the statement row locked: a restore, a second
    // delete or the purge at the same moment waits, then finds it gone.
    await this.statementRepository.manager.transaction(async manager => {
      const statements = manager.getRepository(Statement);
      const transactions = manager.getRepository(Transaction);
      const locked = await statements.findOne({
        where: { id, workspaceId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) {
        throw new NotFoundException(appError('STATEMENT_NOT_FOUND'));
      }
      if (options.fromTrash && !locked.deletedAt) {
        throw new BadRequestException(appError('STORAGE_FILE_NOT_IN_TRASH'));
      }
      await assertRowsRemovable(transactions, { statementId: id, workspaceId });
      const rowIds = (
        await transactions.find({ where: { statementId: id, workspaceId }, select: { id: true } })
      ).map(row => row.id);
      // Its rows and the rows linked to them (repayments, pairs, copies) locked first, in id
      // order and before the copies lock, as a row delete takes them (#1849).
      await lockDeleteClosure(manager, workspaceId, rowIds);
      // Receipts before repayments, as a row delete takes them.
      await sendReceiptsBackToReview(manager, workspaceId, rowIds);
      // Repayments elsewhere linked to its rows go back to their own category.
      const actorId = options.system ? null : userId;
      await putBackRepaymentsOf(manager, this.auditService, workspaceId, rowIds, actorId);
      // Their copies elsewhere get an original before the rows go.
      await handOverCopies(manager, workspaceId, id);
      await deletePromotingCopies(transactions, workspaceId, rowIds);
      await transactions.delete({ statementId: id });
      await statements.delete({ id, workspaceId });
    });

    // Not undoable: the rows and the file are gone, an undo would bring back
    // an empty statement.
    await this.auditService.createEvent({
      workspaceId,
      actorType: options.system ? ActorType.SYSTEM : ActorType.USER,
      actorId: options.system ? null : userId,
      entityType: EntityType.STATEMENT,
      entityId: statement.id,
      action: AuditAction.DELETE,
      diff: { before: { ...statement }, after: null },
      meta: {
        fileName: statement.fileName,
        source: options.system ? 'trash-purge' : 'permanent',
      },
      isUndoable: false,
    });

    this.eventEmitter?.emit('data.deleted', {
      workspaceId,
      actorId: userId,
      actorName: statement.user?.name || statement.user?.email || 'User',
      entityType: 'statement',
      entityLabel: statement.fileName,
      count: 1,
    } satisfies DataDeletedEvent);

    await removeStatementFile(this.statementRepository, statement, this.logger);

    // Invalidate thumbnail cache
    await this.cacheManager.del(`statements:thumbnail:${id}`);
  }

  /**
   * How many rows elsewhere would count in place of its rows were it trashed,
   * with the statements `others` (rows in those count nowhere either).
   */
  async copiesElsewhere(
    id: string,
    others: readonly string[],
    workspaceId: string,
  ): Promise<{ copies: number }> {
    const statement = await this.statementRepository.findOne({
      where: { id, workspaceId },
      select: { id: true },
    });
    if (!statement) {
      throw new NotFoundException(appError('STATEMENT_NOT_FOUND'));
    }
    const ids = [id, ...others];
    return { copies: await copiesElsewhere(this.statementRepository.manager, workspaceId, ids) };
  }

  async restore(id: string, userId: string, workspaceId: string) {
    const statement = await this.statementRepository.findOne({
      where: { id, workspaceId },
      relations: {
        user: true,
      },
    });

    if (!statement) {
      throw new NotFoundException(appError('STATEMENT_NOT_FOUND'));
    }

    await ensureCanModifyStatement(this.workspaceMemberRepository, statement, userId, workspaceId);

    // If the file is in trash, restore it from trash
    if (statement.deletedAt) {
      const trashedAt = new Map([[statement.id, statement.deletedAt]]);
      statement.deletedAt = null;
      const copies = await this.statementRepository.manager.transaction(async manager => {
        await lockRestore(manager, workspaceId);
        await writeTrashState(manager, statement);
        return takeBackStatementRows(manager, workspaceId, [statement.id], trashedAt);
      });
      await this.eventEmitter?.emitAsync(STATEMENTS_RESTORED, { statementIds: [statement.id] });

      // Audit: record permanent removal (used for hard delete flow).
      await this.auditService.createEvent({
        workspaceId,
        actorType: ActorType.USER,
        actorId: userId,
        entityType: EntityType.STATEMENT,
        entityId: statement.id,
        action: AuditAction.ROLLBACK,
        diff: { before: null, after: statement },
        meta: {
          source: 'trash_restore',
        },
        severity: Severity.INFO,
        isUndoable: false,
      });

      return { status: 'restored', source: 'trash', copies };
    }

    // Otherwise, restore file from database if it's missing from disk
    const restored = await this.fileStorageService.restoreFile(statement);
    if (!restored) {
      throw new NotFoundException(appError('STATEMENT_FILE_RESTORE_UNAVAILABLE'));
    }
    return { status: 'restored', source: restored.source };
  }
}
