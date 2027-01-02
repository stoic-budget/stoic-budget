import { NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { Transaction } from '../../../entities/transaction.entity';
import { lockStatements } from '../../statements/helpers/statement-totals';

/**
 * Locks every part of a split group, in id order: the order a delete locks
 * rows in (lockDeleteClosure), so an unsplit and a delete of one of its parts
 * queue instead of deadlocking. Then their statements, before anything else
 * the unsplit writes, as `lockRowToSplit` does. The receipts on the parts are locked first, in
 * id order, as a delete takes them (receipts, then rows): unsplit moves them
 * onto the part it keeps, and taking them after the rows would wait on a delete
 * that holds them while it waits on the rows. Hands the parts back by splitIndex.
 * No relations: Postgres cannot lock the nullable side of an outer join.
 */
export async function lockSplitGroup(
  manager: EntityManager,
  workspaceId: string,
  splitGroupId: string,
): Promise<Transaction[]> {
  await manager.query(
    `SELECT r.id FROM receipts r
      WHERE r.workspace_id = $1
        AND r.transaction_id IN (
          SELECT t.id FROM transactions t WHERE t.workspace_id = $1 AND t.split_group_id = $2
        )
      ORDER BY r.id
        FOR UPDATE`,
    [workspaceId, splitGroupId],
  );
  const repo = manager.getRepository(Transaction);
  const parts = await repo.find({
    where: { workspaceId, splitGroupId },
    order: { id: 'ASC' },
    lock: { mode: 'pessimistic_write' },
  });
  await lockStatements(
    repo.manager,
    workspaceId,
    parts.map(part => part.statementId),
  );
  return parts.sort((a, b) => (a.splitIndex ?? 0) - (b.splitIndex ?? 0));
}

/**
 * The row a split reshapes, read again under a write lock, then its statement.
 * The parts the split inserts take a key-share lock on the statement through
 * their foreign key, and the recount after them wants it for update: taken
 * that late, two splits in one statement deadlock (#1722). Row first, then
 * statement, as every writer of a statement's rows does.
 */
export async function lockRowToSplit(
  manager: EntityManager,
  workspaceId: string,
  id: string,
): Promise<Transaction> {
  const locked = await manager.getRepository(Transaction).findOne({
    where: { id, workspaceId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!locked) {
    throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
  }
  await lockStatements(manager, workspaceId, [locked.statementId]);
  return locked;
}
