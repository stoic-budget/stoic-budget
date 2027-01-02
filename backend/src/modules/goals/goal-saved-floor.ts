import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { assertFound } from '../../common/utils/assert-found.util';
import { roundToScale } from '../../common/utils/money.util';
import { Goal, GoalContribution } from '../../entities';
import { GoalItem, GoalItemStatus } from '../../entities/goal-item.entity';
import type { GoalProgressService } from './goal-progress.service';

type FloorCode = 'GOAL_WITHDRAWAL_OVER_SAVED' | 'GOAL_DEPOSIT_ALREADY_WITHDRAWN';

/**
 * A change that takes money out of a goal (a withdrawal, removing or unlinking a
 * deposit) never leaves it below zero (#1365, #1811). Changes to one goal queue on
 * its row, so two at once cannot both pass. The total is counted again after the
 * write, so a row already gone or one the goal does not count changes nothing.
 */
export function keepingSavedAboveZero<T>(
  manager: EntityManager,
  progress: GoalProgressService,
  goal: Pick<Goal, 'id' | 'workspaceId'>,
  refusal: FloorCode,
  write: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  return manager.transaction(async tx => {
    const locked = await tx.getRepository(Goal).findOne({
      where: { id: goal.id, workspaceId: goal.workspaceId },
      lock: { mode: 'pessimistic_write' },
    });
    assertFound(locked, 'Goal');
    const before = await progress.contributedTotal(goal.workspaceId, locked, tx);
    const result = await write(tx);
    const after = await progress.contributedTotal(goal.workspaceId, locked, tx);
    // Only a change that takes out is refused: removing a withdrawal always may.
    if (after < before && roundToScale(after) < 0) {
      throw new ConflictException(appError(refusal));
    }
    return result;
  });
}

/**
 * Refuses an expense the goal has not saved, unless it pays one of its planned cost
 * lines (#1937). Asked before it is counted, so a row still pending at the bank is
 * refused too. An expense already on the goal is asked again only when it gives up
 * its cost line, which would leave it an ordinary one. Changes to one goal queue on
 * its row.
 */
export async function assertSavedCovers(
  tx: EntityManager,
  progress: GoalProgressService,
  goal: Goal,
  row: {
    transactionId: string;
    isPending: boolean;
    amount: number;
    goalItemId: string | null | undefined;
  },
): Promise<void> {
  const { id, workspaceId } = goal;
  const { transactionId, goalItemId } = row;
  await tx
    .getRepository(Goal)
    .findOne({ where: { id, workspaceId }, lock: { mode: 'pessimistic_write' } });
  const items = tx.getRepository(GoalItem);
  const line = goalItemId && { id: goalItemId, goalId: id, workspaceId };
  const planned = line && { ...line, status: GoalItemStatus.PLANNED };
  if (planned && (await items.exists({ where: planned }))) return;
  const own = { goalId: id, workspaceId, transactionId };
  const onGoal = await tx.getRepository(GoalContribution).exists({ where: own });
  // The same link sent twice, or a change of line, passes.
  if (onGoal && !(goalItemId === null && (await items.exists({ where: own })))) return;
  // A counted row is in the total already.
  const adds = onGoal && !row.isPending ? 0 : row.amount;
  const total = await progress.contributedTotal(workspaceId, goal, tx);
  if (roundToScale(total + adds, goal.currency) < 0) {
    throw new ConflictException(appError('GOAL_WITHDRAWAL_OVER_SAVED'));
  }
}

/**
 * Removes a contribution, unless withdrawals since took out the money it put in
 * (#1811). Answers whether it was still there: a second remove sent at once finds
 * it gone and changes nothing.
 */
export async function removeContributionKeepingSaved(
  manager: EntityManager,
  progress: GoalProgressService,
  contribution: Pick<GoalContribution, 'id' | 'goalId' | 'workspaceId'>,
): Promise<boolean> {
  const { id, goalId, workspaceId } = contribution;
  const removed = await keepingSavedAboveZero(
    manager,
    progress,
    { id: goalId, workspaceId },
    'GOAL_DEPOSIT_ALREADY_WITHDRAWN',
    tx => tx.delete(GoalContribution, { id, workspaceId }),
  );
  return Boolean(removed.affected);
}
