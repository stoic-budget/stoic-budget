import { randomUUID } from 'node:crypto';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Cache } from 'cache-manager';
import { type EntityManager, In, IsNull, Not, type Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { ensureCanEdit } from '../../../common/utils/ensure-can-edit.util';
import { assertRowsRemovable } from '../../../common/utils/tax-lock.util';
import { ActorType, AuditAction, EntityType } from '../../../entities/audit-event.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { User } from '../../../entities/user.entity';
import { WorkspaceMember } from '../../../entities/workspace-member.entity';
import { AuditService } from '../../audit/audit.service';
import type { DataDeletedEvent } from '../../notifications/events/notification-events';
import { recountStatementTotals } from '../../statements/helpers/statement-totals';
import { withLoanPaymentLegs } from '../helpers/loan-payment-legs';
import { keepReceiptsOnSplit, sendReceiptsBackToReview } from '../helpers/receipts-on-deleted-rows';
import { putBackRepaymentsOf } from '../helpers/repayments-on-delete';
import { lockReceiptsForDelete, lockRows } from '../helpers/rows-deleted-directly';
import {
  type DeletedRowLinks,
  deleteAndDetach,
  linksOf,
  lockDeleteClosure,
} from '../helpers/transaction-delete-links';
import { foldMirrors, mirrorLegsOf } from '../helpers/transfer-mirrors';

type RemovedRow = { row: Transaction; links: DeletedRowLinks };

/**
 * Deleting transactions, one (`DELETE /transactions/:id`) or many
 * (`POST /transactions/bulk-delete`): both routes go through `remove`, so a
 * bulk delete is exactly a run of single deletes, only all or nothing.
 *
 * What hangs on a deleted row is kept true here, not left to the foreign keys:
 * - the other leg of a transfer or full reimbursement is released, or it stays
 *   out of every income and spending figure with no partner to explain it;
 *   a mirror leg booked by "transfer to account" is deleted with the row;
 * - a row flagged as a duplicate of a deleted one is unflagged, or the charge
 *   disappears from the books with its master (and Review cannot settle a
 *   duplicate whose master is gone);
 * - the last part left of a split is a plain row again, as unsplit leaves it;
 * - the statements of the deleted rows are recounted from their rows.
 * Each row's audit entry records those links (`DeletedRowLinks`); undoing that
 * entry (RollbackService, one row at a time) puts them back.
 *
 * Everything else that hangs on a row follows its foreign key and is NOT put
 * back by an undo: tags, attachments, notes, goal contributions, subscription
 * charges and item images are deleted with it (CASCADE); payables, payable
 * payments and ledger entries lose the link (SET NULL), and the ledger sync
 * reverses the orphaned postings. A receipt approved onto a deleted row goes
 * back to Review, to be booked or attached again (#1800), unless the row was a
 * split part and other parts stay: then it moves to one of them. Undo approves
 * a receipt sent back onto the row again, while it still waits in Review. A
 * receipt on a transfer fee the delete drops goes back to Review too (#1884);
 * undo books the fee again as a new row and does not re-attach that receipt.
 */
@Injectable()
export class TransactionDeleteService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(WorkspaceMember)
    private readonly workspaceMemberRepository: Repository<WorkspaceMember>,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
    private readonly auditService: AuditService,
    @Optional() private readonly eventEmitter?: EventEmitter2,
  ) {}

  /**
   * Deletes the given rows of the workspace and answers how many went.
   *
   * Every id must be a row of this workspace: one that is not (gone, never
   * there, or another workspace's) refuses the whole request with the same
   * "not found" either way, and nothing is deleted.
   */
  async remove(ids: readonly string[], workspaceId: string, userId: string): Promise<number> {
    return (await this.removeWithEvents(ids, workspaceId, userId)).count;
  }

  /**
   * `remove`, answering also the audit events of the rows it deleted: undoing
   * them brings the rows back (a receipt's trash keeps them for its restore).
   *
   * With `outer`, the rows, their links and their audit events are written in
   * that caller's transaction, so a caller with steps of its own (a receipt
   * going to the trash) commits or loses all of it together. What must not
   * happen before the commit (the reports cache, the notice) is `afterCommit`:
   * the caller runs it once its transaction is committed. Without `outer` it
   * has been run already.
   */
  async removeWithEvents(
    ids: readonly string[],
    workspaceId: string,
    userId: string,
    outer?: EntityManager,
    prepared?: string[],
    /** The receipt going to the trash with these rows: it keeps its approval for a restore. */
    leaveReceiptId?: string,
  ): Promise<{ count: number; auditEventIds: string[]; afterCommit: () => Promise<void> }> {
    // With `outer`, the caller asks `rowsFor` before it opens its transaction: reads
    // through other pool connections while it is open can starve the pool.
    const unique = prepared ?? (await this.rowsToRemove(ids, workspaceId, userId));

    const removed = outer
      ? await this.deleteRows(outer, unique, workspaceId, userId, { leaveReceiptId })
      : await this.transactionRepository.manager.transaction(manager =>
          this.deleteRows(manager, unique, workspaceId, userId),
        );

    // One batch id, so the activity log shows the delete as one step; undo is per row.
    const batchId = removed.length > 1 ? randomUUID() : null;
    const auditEventIds: string[] = [];
    for (const { row: transaction, links } of foldMirrors(removed)) {
      // Audit: record deletion for potential rollback, with what the delete
      // took apart around the row, so undo can put exactly that back.
      const event = await this.auditService.createEvent(
        {
          workspaceId,
          actorType: ActorType.USER,
          actorId: userId,
          entityType: EntityType.TRANSACTION,
          entityId: transaction.id,
          action: AuditAction.DELETE,
          diff: { before: transaction, after: null },
          meta: { statementId: transaction.statementId, links },
          batchId,
          isUndoable: true,
        },
        outer,
      );
      auditEventIds.push(event.id);
    }

    const afterCommit = async () => {
      await this.cacheManager.set(`reports:version:${workspaceId}`, Date.now().toString(), 0);
      // One notice for the lot. It names the row only when there is one, and
      // never a private one: every member gets the notice, the merchant is the owner's.
      const only = removed[0]?.row;
      const label =
        removed.length === 1 && only && !only.isPrivate
          ? only.documentNumber || only.counterpartyName
          : undefined;
      this.eventEmitter?.emit('data.deleted', {
        workspaceId,
        actorId: userId,
        actorName: await this.resolveActorName(userId),
        entityType: 'transaction',
        entityLabel: label,
        count: removed.length,
      } satisfies DataDeletedEvent);
    };
    if (!outer) await afterCommit();
    return {
      count: removed.length,
      auditEventIds,
      afterCommit: outer ? afterCommit : async () => {},
    };
  }

  /**
   * Refuses exactly as `remove` would for these rows, without deleting
   * anything: a caller with steps of its own (a receipt trashing its scan)
   * checks first, so a refusal leaves everything as it was.
   */
  async assertRemovable(ids: readonly string[], workspaceId: string, userId: string) {
    const unique = await this.rowsToRemove(ids, workspaceId, userId);
    const found = await this.transactionRepository.count({
      where: { workspaceId, id: In(unique) },
    });
    if (found !== unique.length) {
      throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
    }
    await refuseUnremovable(this.transactionRepository, unique, workspaceId);
  }

  /** The rows a delete of these takes (loan legs, mirror legs), once the caller may delete. */
  rowsFor(ids: readonly string[], workspaceId: string, userId: string): Promise<string[]> {
    return this.rowsToRemove(ids, workspaceId, userId);
  }

  /** The rows a delete of these takes, once the caller may delete. */
  private async rowsToRemove(ids: readonly string[], workspaceId: string, userId: string) {
    await ensureCanEdit(
      this.workspaceMemberRepository,
      workspaceId,
      userId,
      'canEditStatements',
      'STATEMENTS_EDIT_FORBIDDEN',
    );
    const manager = this.transactionRepository.manager;
    const withLegs = await withLoanPaymentLegs(manager, workspaceId, [...new Set(ids)]);
    // A mirror leg goes with its row, and comes back with it on undo.
    return [...withLegs, ...(await mirrorLegsOf(manager, workspaceId, withLegs))];
  }

  private async deleteRows(
    manager: EntityManager,
    ids: string[],
    workspaceId: string,
    userId: string,
    // An object, not another string beside `userId`: the two cannot be swapped unnoticed.
    { leaveReceiptId }: { leaveReceiptId?: string } = {},
  ): Promise<RemovedRow[]> {
    const repo = manager.getRepository(Transaction);

    // The same request sent twice queues here, and the second one then finds
    // the rows gone instead of deleting twice. Two deletes touching each
    // other's partners queue too: the whole closure is locked in id order.
    // The receipts first, as an approve takes them: one approving a receipt on
    // these rows meanwhile is waited for, not deadlocked, and seen approved.
    const { rows: going, locked } = await lockReceiptsForDelete(manager, workspaceId, ids);
    const closure = await lockDeleteClosure(manager, workspaceId, ids);
    // The fees of the pairs and what cascades with the rows, as an approve onto one would.
    await lockRows(
      manager,
      workspaceId,
      locked.filter(id => !closure.some(row => row.id === id)),
    );
    const targets = closure.filter(row => ids.includes(row.id));
    if (targets.length !== ids.length) {
      throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
    }

    await refuseUnremovable(repo, ids, workspaceId);

    // The snapshot the audit keeps, as `findOne` reads a row: undo rebuilds from it.
    const rows = await repo.find({
      where: { workspaceId, id: In(ids) },
      relations: { category: true, branch: true, wallet: true, payee: true },
      order: { id: 'ASC' },
    });
    const feePairs = await pairsWithFee(manager, workspaceId, rows);
    const removed = rows.map(row => ({
      row,
      links: {
        ...linksOf(row, closure),
        ...(row.transferPairId && feePairs.has(row.transferPairId) ? { feeBooked: true } : {}),
      },
    }));

    await keepReceiptsOnSplit(manager, workspaceId, ids, closure, leaveReceiptId);
    const sent = await sendReceiptsBackToReview(manager, workspaceId, ids, leaveReceiptId);
    // A fee booked off a deleted row whose pair is already gone cascades with it (#1884).
    const offshoots = going.filter(id => !ids.includes(id));
    await sendReceiptsBackToReview(manager, workspaceId, offshoots, leaveReceiptId);
    for (const { row, links } of removed) {
      const receipts = sent.filter(receipt => receipt.transactionId === row.id);
      if (receipts.length > 0) links.receipts = receipts;
    }
    // Before the delete: the foreign key clears the link the put-back looks for.
    await putBackRepaymentsOf(manager, this.auditService, workspaceId, ids, userId);
    await deleteAndDetach(manager, workspaceId, targets);
    await recountStatementTotals(
      manager,
      workspaceId,
      targets.map(row => row.statementId),
    );
    return removed;
  }

  private async resolveActorName(userId: string): Promise<string> {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: { name: true, email: true },
    });
    return user?.name || user?.email || 'User';
  }
}

/** What refuses a delete of these rows, whoever asks. */
async function refuseUnremovable(
  repo: Repository<Transaction>,
  ids: string[],
  workspaceId: string,
): Promise<void> {
  // A locked row refuses, and so does a payment whose loan interest is locked.
  await assertRowsRemovable(repo, { workspaceId, id: In(ids) });
  // A split loan payment and its interest go together, by joining them back:
  // deleted apart, an undo could not put the pair back as it was.
  const split = await repo.count({
    where: [
      { workspaceId, id: In(ids), loanInterestOfId: Not(IsNull()) },
      { workspaceId, loanInterestOfId: In(ids) },
    ],
  });
  if (split > 0) {
    throw new BadRequestException(appError('LOAN_PAYMENT_SPLIT_FIRST_JOIN'));
  }
}

/** Which of these rows' transfer pairs have a fee booked beside them. */
async function pairsWithFee(
  manager: EntityManager,
  workspaceId: string,
  rows: Array<Pick<Transaction, 'transferPairId'>>,
): Promise<Set<string>> {
  const pairIds = [
    ...new Set(rows.flatMap(row => (row.transferPairId ? [row.transferPairId] : []))),
  ];
  if (pairIds.length === 0) return new Set();
  const found: Array<{ transfer_pair_id: string }> = await manager.query(
    `SELECT DISTINCT leg.transfer_pair_id FROM transactions leg
       JOIN transactions fee ON fee.transfer_fee_of_id = leg.id
      WHERE leg.workspace_id = $1 AND leg.transfer_pair_id = ANY($2::uuid[])`,
    [workspaceId, pairIds],
  );
  return new Set(found.map(row => row.transfer_pair_id));
}
