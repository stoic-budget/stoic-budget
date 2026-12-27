import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import type { Category } from '../../entities/category.entity';

/**
 * A category with subcategories neither goes nor merges away: the subcategories would lose
 * their parent without a word. The refusal names them so the person knows what to clear first.
 */
export function assertNoSubcategories(category: Category): void {
  refuseIfAny(
    category,
    (category.children ?? [])
      .filter(child => child.workspaceId === category.workspaceId)
      .map(child => child.name),
  );
}

function refuseIfAny(category: Category, children: string[]): void {
  if (children.length > 0) {
    const names = [...children].sort((a, b) => a.localeCompare(b)).join(', ');
    throw new ConflictException(
      appError('CATEGORY_HAS_SUBCATEGORIES', { name: category.name, names }),
    );
  }
}

/** Postgres refused the delete because a category still names this one as its parent. */
const isSubcategoryReference = (error: unknown): boolean => {
  const driver = (error as { driverError?: { code?: unknown; table?: unknown } }).driverError;
  return driver?.code === '23503' && driver.table === 'categories';
};

/**
 * Deletes the category; a system one is refused. Transactions lose it through their foreign key;
 * a statement keeps one too (a manual expense's, a trashed one's as well) and loses it here, or
 * the delete was refused as "still in use" (#1692). Budgets and tax rules go with it by cascade.
 */
export async function deleteCategory(manager: EntityManager, category: Category): Promise<void> {
  if (category.isSystem) {
    throw new ForbiddenException(appError('CATEGORY_SYSTEM_UNDELETABLE'));
  }
  assertNoSubcategories(category);
  try {
    await manager.transaction(async tx => {
      await tx.query(
        'UPDATE statements SET category_id = NULL WHERE workspace_id = $1 AND category_id = $2',
        [category.workspaceId, category.id],
      );
      await tx.query('DELETE FROM categories WHERE id = $1 AND workspace_id = $2', [
        category.id,
        category.workspaceId,
      ]);
    });
  } catch (error) {
    // A subcategory added since the category was read: the same refusal, with its name.
    if (isSubcategoryReference(error)) {
      const children: Array<{ name: string }> = await manager.query(
        'SELECT name FROM categories WHERE parent_id = $1 AND workspace_id = $2',
        [category.id, category.workspaceId],
      );
      refuseIfAny(
        category,
        children.map(child => child.name),
      );
    }
    throw error;
  }
}
