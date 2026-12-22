import type { Repository } from 'typeorm';
import type { Budget } from '../../../entities/budget.entity';
import type { Category } from '../../../entities/category.entity';
import { periodPosition } from '../../budgets/budget-period-position.util';

/**
 * Whether a budget watches a category on `today`, as the Budgets page counts it: an active budget
 * (its window takes in today) on the category itself or on one above it. Without the category
 * tree, only a budget on the category itself.
 */
export async function budgetWatch(
  budgets: Pick<Repository<Budget>, 'find'>,
  categories: Pick<Repository<Category>, 'find'> | undefined,
  workspaceId: string,
  today: Date,
): Promise<(categoryId: string) => boolean> {
  const [rows, tree] = await Promise.all([
    budgets.find({
      where: { workspaceId },
      select: { categoryId: true, periodType: true, startsOn: true, endsOn: true },
    }),
    categories?.find({ where: { workspaceId }, select: { id: true, parentId: true } }) ?? [],
  ]);
  // Ended on the 3rd or starting on the 28th: inactive today, as the Budgets page shows it.
  const budgeted = new Set(
    rows.filter(row => periodPosition(row, today).isActive).map(row => row.categoryId),
  );
  const parentOf = new Map(tree.map(category => [category.id, category.parentId]));
  return categoryId => {
    const seen = new Set<string>();
    for (
      let id: string | null | undefined = categoryId;
      id && !seen.has(id);
      id = parentOf.get(id)
    ) {
      if (budgeted.has(id)) {
        return true;
      }
      seen.add(id);
    }
    return false;
  };
}
