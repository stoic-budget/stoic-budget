import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { assertFound } from '../../common/utils/assert-found.util';
import { roundToScale } from '../../common/utils/money.util';
import { Goal } from '../../entities';
import type { GoalProgressService } from './goal-progress.service';

type FloorCode = 'GOAL_WITHDRAWAL_OVER_SAVED' | 'GOAL_DEPOSIT_ALREADY_WITHDRAWN';

/**
 * A change that takes money out of a goal (a withdrawal, removing a deposit)
 * never leaves it below zero (#1365, #1811). Changes to one goal queue on its
 * row, so two at once cannot both pass the check.
 */
export function keepingSavedAboveZero<T>(
  manager: EntityManager,
  progress: GoalProgressService,
  goal: Pick<Goal, 'id' | 'workspaceId'>,
  change: { amount: number; refusal: FloorCode },
  write: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  return manager.transaction(async tx => {
    const locked = await tx.getRepository(Goal).findOne({
      where: { id: goal.id, workspaceId: goal.workspaceId },
      lock: { mode: 'pessimistic_write' },
    });
    assertFound(locked, 'Goal');
    const saved = await progress.contributedTotal(goal.workspaceId, locked);
    // Only a change that takes out is refused: removing a withdrawal always may.
    if (change.amount < 0 && roundToScale(saved + change.amount) < 0) {
      throw new ConflictException(appError(change.refusal));
    }
    return write(tx);
  });
}
