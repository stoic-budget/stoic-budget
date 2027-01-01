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
 * What a row of the budgets import does, the same decision in a dry run and in the import:
 * created when the category has no budget for that period yet, skipped as unchanged at the same
 * limit and currency, else updated. `categoryKey` is the category's id, or in a dry run a key for a
 * category the file would create.
 */
export function budgetPreview(
  byKey: Map<string, Pick<Budget, 'id' | 'limitAmount' | 'currency'>>,
  categoryKey: string,
  periodType: BudgetPeriodType,
  limit: number,
  stated: string | null | undefined,
): Pick<RowResult, 'status' | 'reason' | 'id'> {
  const current = byKey.get(`${categoryKey}|${periodType}`);
  if (!current) {
    return { status: 'created' };
  }
  const id = current.id ? { id: current.id } : {};
  const recurrency = !!stated && stated !== current.currency.toUpperCase();
  return Number(current.limitAmount) === limit && !recurrency
    ? { status: 'skipped', reason: 'unchanged', ...id }
    : { status: 'updated', ...id };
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
  const outcome = budgetPreview(
    byKey,
    input.categoryId,
    input.periodType,
    input.limit,
    input.stated,
  );
  if (current) {
    const recurrency =
      input.stated && input.stated !== current.currency.toUpperCase() ? input.stated : undefined;
    if (outcome.status === 'skipped') {
      return outcome;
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
