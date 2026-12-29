import { NotFoundException } from '@nestjs/common';
import type { EntityManager, Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { Transaction } from '../../../entities/transaction.entity';
import { lockStatements } from '../../statements/helpers/statement-totals';

/**
 * Locks every part of a split group, in id order: the order a delete locks
 * rows in (lockDeleteClosure), so an unsplit and a delete of one of its parts
 * queue instead of deadlocking. Then their statements, before anything else
 * the unsplit writes, as `lockRowToSplit` does. Hands the parts back by
 * splitIndex. No relations: Postgres cannot lock the nullable side of an outer join.
 */
export async function lockSplitGroup(
  repo: Repository<Transaction>,
  workspaceId: string,
  splitGroupId: string,
): Promise<Transaction[]> {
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
