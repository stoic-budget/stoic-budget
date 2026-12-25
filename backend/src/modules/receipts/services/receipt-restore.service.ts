import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cache } from 'cache-manager';
import { Not, type Repository } from 'typeorm';
import {
  assertApiKeyScopes,
  type PermissionSubject,
} from '../../../common/authz/request-permissions';
import { Permission } from '../../../common/enums/permissions.enum';
import { appError } from '../../../common/errors/app-error';
import { ensureCanEdit } from '../../../common/utils/ensure-can-edit.util';
import type { ReceiptRestoreResult } from '../../../contracts';
import { ActorType, AuditAction, EntityType, Severity } from '../../../entities/audit-event.entity';
import { Receipt } from '../../../entities/receipt.entity';
import { Statement } from '../../../entities/statement.entity';
import { WorkspaceMember } from '../../../entities/workspace-member.entity';
import { AuditService } from '../../audit/audit.service';
import { takeBackStatementRows } from '../../transactions/helpers/take-back-rows';
import { type ExpenseOutcome, restoreExpense } from '../receipt-restore-expense';
import { isBeingRestored } from '../receipt-trash';

/**
 * A receipt back from the trash (#649). It always comes back; the expense its
 * delete took is put back by undoing the delete's audit events, and any that
 * cannot be undone are named in the answer, never hidden.
 *
 * What an undo does not bring back: what the transactions' own delete takes
 * with the row by foreign key (the row's tags, attachments, notes, goal
 * contributions, subscription charges and item images; see TransactionDeleteService).
 * The receipt's own tags, files and place stay on the receipt, which kept them.
 */
@Injectable()
export class ReceiptRestoreService {
  constructor(
    @InjectRepository(Receipt)
    private readonly receiptRepository: Repository<Receipt>,
    @InjectRepository(WorkspaceMember)
    private readonly memberRepository: Repository<WorkspaceMember>,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
    private readonly auditService: AuditService,
  ) {}

  async restore(
    id: string,
    workspaceId: string,
    userId: string,
    apiKey?: PermissionSubject['apiKey'],
    viewerMemberId: string | null = null,
  ): Promise<ReceiptRestoreResult> {
    await ensureCanEdit(
      this.memberRepository,
      workspaceId,
      userId,
      'canEditStatements',
      'STATEMENTS_EDIT_FORBIDDEN',
    );
    // The receipt stays in the trash until everything is done. The claim (a short
    // transaction under the row lock) only stamps `restoring_at`: a second restore, a
    // delete and a purge meanwhile are refused (409), and a restore that died is
    // claimed again once its stamp is stale. Nothing here holds a transaction while
    // other pool connections work: each undo is a transaction of its own, and the
    // last step is one more short transaction that brings the receipt back.
    const claimedAt = new Date();
    const receipt = await this.claim(id, workspaceId, claimedAt);
    const expenses: ExpenseOutcome[] = [];
    try {
      const auditIds = receipt.trashedExpenseAuditIds ?? [];
      // Booking a row again is what creating one is: a scoped key needs the
      // scope that books a row without a statement (the manual expense's).
      if (auditIds.length > 0) assertApiKeyScopes([Permission.STATEMENT_UPLOAD], apiKey);

      // Each undo commits on its own and is safe to repeat (already back, already
      // undone): after a failure the receipt is still in the trash with its ids, the
      // expenses undone so far stay back, and a retry reports them as already back.
      const manager = this.receiptRepository.manager;
      for (const auditEventId of auditIds) {
        expenses.push(
          await restoreExpense({ audit: this.auditService, manager }, auditEventId, {
            workspaceId,
            userId,
            viewerMemberId,
          }),
        );
      }
      const events = await this.auditService.findEventsByEntity(
        EntityType.RECEIPT,
        id,
        workspaceId,
      );
      const deleted = events.find(event => event.action === AuditAction.DELETE);
      const transactionId = await this.freeLink(
        linkedRow(receipt, expenses, deleted?.diff),
        id,
        workspaceId,
      );
      const { statementRestored, link } = await manager.transaction(async tx => {
        const receipts = tx.getRepository(Receipt);
        const claim = await receipts.findOne({
          where: { id, workspaceId },
          withDeleted: true,
          lock: { mode: 'pessimistic_write' },
        });
        // Our claim went stale and another restore took the receipt: leave it to that one.
        if (claim?.restoringAt?.getTime() !== claimedAt.getTime()) {
          throw new ConflictException(appError('RECEIPT_RESTORE_IN_PROGRESS'));
        }
        const scanBack = await this.takeBackScan(
          tx,
          receipt,
          deleted ? deleted.meta?.statementDeleted === true : null,
        );
        // A row it was attached to, and kept in the trash, may have been given to another
        // receipt meanwhile (`freeLink` said so), or deleted since (the key cleared it).
        const link = receipt.transactionId && !claim.transactionId ? null : transactionId;
        await receipts.update(
          { id, workspaceId },
          { deletedAt: null, restoringAt: null, trashedExpenseAuditIds: null, transactionId: link },
        );
        return { statementRestored: scanBack, link };
      });
      const result: ReceiptRestoreResult = {
        id,
        statementRestored,
        transactionId: link,
        expenses,
      };
      await this.cacheManager.set(`reports:version:${workspaceId}`, Date.now().toString(), 0);
      await this.recordAudit(workspaceId, userId, result);
      return result;
    } catch (error) {
      // Not done: still in the trash with its ids, free to be restored again.
      await this.receiptRepository.update(
        { id, workspaceId, restoringAt: claimedAt },
        { restoringAt: null },
      );
      if (expenses.length > 0) {
        await this.recordAudit(
          workspaceId,
          userId,
          { id, statementRestored: false, transactionId: null, expenses },
          'trash_restore_failed',
        );
      }
      throw error;
    }
  }

  private async claim(id: string, workspaceId: string, now: Date): Promise<Receipt> {
    return this.receiptRepository.manager.transaction(async manager => {
      const receipts = manager.getRepository(Receipt);
      const receipt = await receipts.findOne({
        where: { id, workspaceId },
        withDeleted: true,
        lock: { mode: 'pessimistic_write' },
      });
      if (!receipt) throw new NotFoundException(appError('RECEIPT_NOT_FOUND'));
      if (!receipt.deletedAt) throw new ConflictException(appError('RECEIPT_NOT_IN_TRASH'));
      if (isBeingRestored(receipt, now)) {
        throw new ConflictException(appError('RECEIPT_RESTORE_IN_PROGRESS'));
      }
      await receipts.update({ id, workspaceId }, { restoringAt: now });
      return receipt;
    });
  }

  /** The row to link, unless another live receipt points at it already. */
  private async freeLink(
    transactionId: string | null,
    receiptId: string,
    workspaceId: string,
  ): Promise<string | null> {
    if (!transactionId) return null;
    const taken = await this.receiptRepository.existsBy({
      workspaceId,
      transactionId,
      id: Not(receiptId),
    });
    return taken ? null : transactionId;
  }

  private async takeBackScan(
    manager: import('typeorm').EntityManager,
    receipt: Receipt,
    wasTrashedWithIt: boolean | null,
  ): Promise<boolean> {
    if (!receipt.statementId) return false;
    const statements = manager.getRepository(Statement);
    const statement = await statements.findOne({
      where: { id: receipt.statementId, workspaceId: receipt.workspaceId },
    });
    if (!statement?.deletedAt) return false;
    // The receipt's delete event says whether the scan went with it; once that entry
    // has expired, a statement trashed within a minute of the receipt went with it.
    const together =
      wasTrashedWithIt ??
      Math.abs(statement.deletedAt.getTime() - (receipt.deletedAt as Date).getTime()) < 60_000;
    if (!together) return false;
    await statements.update(
      { id: statement.id, workspaceId: receipt.workspaceId },
      { deletedAt: null },
    );
    await takeBackStatementRows(manager, receipt.workspaceId, [statement.id]);
    return true;
  }

  private async recordAudit(
    workspaceId: string,
    userId: string,
    result: ReceiptRestoreResult,
    source = 'trash_restore',
  ) {
    try {
      await this.auditService.createEvent({
        workspaceId,
        actorType: ActorType.USER,
        actorId: userId,
        entityType: EntityType.RECEIPT,
        entityId: result.id,
        action: AuditAction.ROLLBACK,
        diff: { before: null, after: { transactionId: result.transactionId } },
        meta: {
          source,
          statementRestored: result.statementRestored,
          expenses: result.expenses,
        },
        severity: Severity.INFO,
        isUndoable: false,
      });
    } catch {
      // The restore stands; a missing trail entry must not undo it.
    }
  }
}

/**
 * The row the receipt points at again: the one it had when deleted (its delete
 * event kept it), if that row is back; else the only one that came back.
 */
function linkedRow(
  receipt: Receipt,
  expenses: readonly ExpenseOutcome[],
  deletedDiff: unknown,
): string | null {
  if (receipt.transactionId) return receipt.transactionId;
  const back = expenses
    .filter(
      expense =>
        (expense.status === 'restored' || expense.status === 'already_back') &&
        expense.transactionId,
    )
    .map(expense => expense.transactionId as string);
  const had = (deletedDiff as { before?: { transactionId?: unknown } } | null)?.before
    ?.transactionId;
  if (typeof had === 'string' && back.includes(had)) return had;
  return back.length === 1 ? back[0] : null;
}
