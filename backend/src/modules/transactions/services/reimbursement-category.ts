import type { EntityManager } from 'typeorm';
import {
  ActorType,
  AuditAction,
  AuditEvent,
  EntityType,
} from '../../../entities/audit-event.entity';
import { Category, CategoryType } from '../../../entities/category.entity';
import { Transaction, TransactionCategorySource } from '../../../entities/transaction.entity';
import type { AuditService } from '../../audit/audit.service';

/** Meta keys of the history entries linking and unlinking write about the category. */
const SET_BY_LINK = 'categorySetByReimbursement';
const PUT_BACK_BY_UNLINK = 'categoryPutBackByUnlink';
const PUT_BACK_BY_DELETE = 'categoryPutBackByDelete';

type CategoryState = Pick<Transaction, 'categoryId' | 'categorySource'>;

/** What writes the history entries: the audit service, or what undo hands in for it. */
export type AuditWriter = Pick<AuditService, 'createEvent'>;

/**
 * The category a repayment takes when it is linked: the expense's, so it lowers
 * that category's spending as a refund does (`refundSql`). Only over no category
 * or an income one; an expense category the person already chose stays. An
 * expense with no category clears an income one: the link alone makes the
 * repayment a refund, and under Salary it would read as negative Salary
 * spending. Null when nothing changes.
 */
export async function categoryForRepayment(
  manager: EntityManager,
  repayment: Transaction,
  expense: Transaction,
): Promise<{ categoryId: string | null } | null> {
  if (repayment.categoryId === expense.categoryId) return null;
  if (repayment.categoryId) {
    const current = await manager.getRepository(Category).findOne({
      where: { id: repayment.categoryId, workspaceId: repayment.workspaceId },
      select: { id: true, type: true },
    });
    if (current?.type === CategoryType.EXPENSE) return null;
  }
  return { categoryId: expense.categoryId };
}

/** Files the repayment under `categoryId` (none when null) and says so in its history, with the category it had. */
export async function setCategoryByLink(
  manager: EntityManager,
  audit: AuditWriter,
  repayment: Transaction,
  expenseId: string,
  categoryId: string | null,
  actorId: string | null,
): Promise<void> {
  const before: CategoryState = {
    categoryId: repayment.categoryId,
    categorySource: repayment.categorySource,
  };
  const after: CategoryState = {
    categoryId,
    categorySource: categoryId ? TransactionCategorySource.MANUAL : null,
  };
  await manager
    .getRepository(Transaction)
    .update(
      { id: repayment.id, workspaceId: repayment.workspaceId },
      { ...after, categoryReason: null },
    );
  await record(manager, audit, repayment, before, after, actorId, {
    [SET_BY_LINK]: true,
    reimbursementOf: expenseId,
  });
}

/**
 * On unlink: back to the category the link replaced, if the repayment still has
 * the one the link set. A category the person picked since, or a link that set
 * none, leaves it as it is. Either way the link's entry is answered by one of
 * the unlink, so a later link that sets no category cannot be mistaken for it.
 */
export async function putBackCategoryOnUnlink(
  manager: EntityManager,
  audit: AuditWriter,
  repayment: Transaction,
  actorId: string | null,
  options: { byDelete?: boolean } = {},
): Promise<void> {
  const latest = await linkEntryAnswered(manager, repayment);
  if (!latest) {
    return;
  }
  const now: CategoryState = {
    categoryId: repayment.categoryId,
    categorySource: repayment.categorySource,
  };
  const back = await categoryBefore(manager, repayment, latest);
  if (back) {
    await manager
      .getRepository(Transaction)
      .update({ id: repayment.id, workspaceId: repayment.workspaceId }, back);
  }
  // Put back by a delete, it is undone with the delete, never on its own (#1808).
  await record(manager, audit, repayment, now, back ?? now, actorId, {
    [PUT_BACK_BY_UNLINK]: true,
    ...(options.byDelete ? { [PUT_BACK_BY_DELETE]: true } : {}),
  });
}

/**
 * The category unlinking (or deleting its expense) would put the repayment back
 * to, without writing anything; null when it keeps the one it has. The delete
 * preview counts the repayment under it.
 */
export async function categoryPutBackOnUnlink(
  manager: EntityManager,
  repayment: Transaction,
): Promise<CategoryState | null> {
  const latest = await linkEntryAnswered(manager, repayment);
  return latest ? categoryBefore(manager, repayment, latest) : null;
}

/** The entry of the link the repayment still has, when that link set its category. */
async function linkEntryAnswered(
  manager: EntityManager,
  repayment: Transaction,
): Promise<AuditEvent | null> {
  const latest = await latestLinkEntry(manager, repayment);
  const meta = latest?.meta as Record<string, unknown> | null | undefined;
  return latest &&
    meta?.[SET_BY_LINK] === true &&
    meta.reimbursementOf === repayment.reimbursementOfId
    ? latest
    : null;
}

/** The repayment's latest history entry about a link setting or putting back its category. */
function latestLinkEntry(manager: EntityManager, repayment: Transaction) {
  return manager
    .getRepository(AuditEvent)
    .createQueryBuilder('event')
    .where('event.workspace_id = :workspaceId', { workspaceId: repayment.workspaceId })
    .andWhere('event.entity_type = :type', { type: EntityType.TRANSACTION })
    .andWhere('event.entity_id = :id', { id: repayment.id })
    .andWhere(
      `(event.meta ->> '${SET_BY_LINK}' = 'true' OR event.meta ->> '${PUT_BACK_BY_UNLINK}' = 'true')`,
    )
    .orderBy('event.created_at', 'DESC')
    .getOne();
}

/**
 * On undo of a delete: whether the delete put this repayment's category back and
 * nobody changed it since. A category picked by hand stays as it is.
 */
export async function putBackByDelete(
  manager: EntityManager,
  repayment: Transaction,
): Promise<boolean> {
  const latest = await latestLinkEntry(manager, repayment);
  const meta = latest?.meta as Record<string, unknown> | null | undefined;
  const diff = latest?.diff as { before?: CategoryState; after?: CategoryState } | null;
  return (
    meta?.[PUT_BACK_BY_DELETE] === true &&
    diff?.before?.categoryId !== diff?.after?.categoryId &&
    diff?.after?.categoryId === repayment.categoryId
  );
}

/** What the link's entry says the category was, while the one it set is still there. */
async function categoryBefore(
  manager: EntityManager,
  repayment: Transaction,
  linked: AuditEvent,
): Promise<CategoryState | null> {
  const diff = linked.diff as { before?: CategoryState; after?: CategoryState } | null;
  if (!diff?.before || diff.after?.categoryId !== repayment.categoryId) return null;
  const back: CategoryState = {
    categoryId: diff.before.categoryId ?? null,
    categorySource: diff.before.categorySource ?? null,
  };
  // A category deleted since cannot come back: the repayment keeps the one it has.
  const gone =
    back.categoryId !== null &&
    !(await manager
      .getRepository(Category)
      .exists({ where: { id: back.categoryId, workspaceId: repayment.workspaceId } }));
  return gone ? null : back;
}

function record(
  manager: EntityManager,
  audit: AuditWriter,
  repayment: Transaction,
  before: CategoryState,
  after: CategoryState,
  actorId: string | null,
  meta: Record<string, unknown>,
) {
  return audit.createEvent(
    {
      workspaceId: repayment.workspaceId,
      actorType: ActorType.USER,
      actorId,
      entityType: EntityType.TRANSACTION,
      entityId: repayment.id,
      action: AuditAction.UPDATE,
      diff: { before, after },
      meta: { updatedFields: ['categoryId'], ...meta },
      // Nothing to put back when the unlink left the category as it was; a put-back
      // by a delete comes back with the delete's undo.
      isUndoable: before.categoryId !== after.categoryId && meta[PUT_BACK_BY_DELETE] !== true,
    },
    manager,
  );
}
