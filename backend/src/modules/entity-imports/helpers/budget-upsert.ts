import { IsNull } from 'typeorm';
import { clockDate } from '../../../common/utils/workspace-clock.util';
import { Budget, type BudgetPeriodType } from '../../../entities/budget.entity';
import { limitHistoryAfter } from '../../budgets/budget-limit-history';
import { computePeriodRange } from '../../budgets/budget-period.util';
import type { ImportContext, RowResult } from '../targets/target.types';

type BudgetContext = Pick<
  ImportContext,
  'manager' | 'workspaceId' | 'userId' | 'created' | 'updated'
>;

/** The workspace's goal-less budgets by category and period, the ones an import may replace. */
export async function budgetsByCategory(ctx: BudgetContext): Promise<Map<string, Budget>> {
  const existing = await ctx.manager
    .getRepository(Budget)
    .find({ where: { workspaceId: ctx.workspaceId, goalId: IsNull() } });
  return new Map(existing.map(item => [`${item.categoryId}|${item.periodType}`, item]));
}

/** What writing this limit would do, without writing it. */
export function budgetOutcome(
  byKey: Map<string, Budget>,
  categoryId: string | null,
  periodType: BudgetPeriodType,
  limit: number,
): RowResult['status'] {
  const current = categoryId ? byKey.get(`${categoryId}|${periodType}`) : undefined;
  if (!current) {
    return 'created';
  }
  return Number(current.limitAmount) === limit ? 'skipped' : 'updated';
}

/**
 * One budget per category and period: an existing one gets its limit replaced
 * (the old limit kept for undo), an equal one is left alone, else one is created.
 */
export async function upsertBudget(
  ctx: BudgetContext,
  byKey: Map<string, Budget>,
  input: {
    categoryId: string;
    periodType: BudgetPeriodType;
    limit: number;
    currency: string;
    /** The currency the row itself states: it alone may change a budget's. */
    stated?: string | null;
    name: string;
  },
): Promise<Pick<RowResult, 'status' | 'reason' | 'id'>> {
  const repo = ctx.manager.getRepository(Budget);
  const key = `${input.categoryId}|${input.periodType}`;
  const current = byKey.get(key);
  if (current) {
    const recurrency =
      input.stated && input.stated !== current.currency.toUpperCase() ? input.stated : undefined;
    if (Number(current.limitAmount) === input.limit && !recurrency) {
      return { status: 'skipped', reason: 'unchanged', id: current.id };
    }
    ctx.updated.push({
      kind: 'budget',
      id: current.id,
      // The history too: an undo puts back exactly what the import replaced.
      before: {
        limitAmount: Number(current.limitAmount),
        currency: current.currency,
        limitHistory: current.limitHistory ?? [],
      },
    });
    // The old limit stays in the history, so rollover counts past periods at it.
    await repo.update(current.id, {
      limitAmount: input.limit,
      ...(recurrency ? { currency: recurrency } : {}),
      ...limitHistoryAfter(
        current,
        { limitAmount: input.limit, currency: recurrency },
        await clockDate(ctx, ctx.workspaceId),
      ),
    });
    return { status: 'updated', id: current.id };
  }
  const { start } = computePeriodRange(input.periodType, await clockDate(ctx, ctx.workspaceId));
  const saved = await repo.save(
    repo.create({
      workspaceId: ctx.workspaceId,
      createdById: ctx.userId,
      name: input.name,
      categoryId: input.categoryId,
      limitAmount: input.limit,
      currency: input.currency,
      periodType: input.periodType,
      currentPeriodStart: start,
      goalId: null,
    }),
  );
  byKey.set(key, saved);
  ctx.created.push({ kind: 'budget', id: saved.id });
  return { status: 'created', id: saved.id };
}
