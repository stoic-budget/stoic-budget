import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import type { Category } from '../../entities/category.entity';

/**
 * A category with subcategories neither goes nor merges away: the subcategories would lose
 * their parent without a word. The refusal names them so the person knows what to clear first.
 */
export function assertNoSubcategories(category: Category): void {
  const names = (category.children ?? [])
    .filter(child => child.workspaceId === category.workspaceId)
    .map(child => child.name)
    .sort((a, b) => a.localeCompare(b));
  if (names.length > 0) {
    throw new ConflictException(
      appError('CATEGORY_HAS_SUBCATEGORIES', { name: category.name, names: names.join(', ') }),
    );
  }
}

/**
 * Deletes the category; a system one is refused. Transactions lose it through their foreign key; a statement keeps
 * one too (a manual expense's, a trashed one's as well) and loses it here, or the delete
 * was refused as "still in use" (#1692). Budgets and tax rules go with it by cascade.
 */
export async function deleteCategory(manager: EntityManager, category: Category): Promise<void> {
  if (category.isSystem) {
    throw new ForbiddenException(appError('CATEGORY_SYSTEM_UNDELETABLE'));
  }
  assertNoSubcategories(category);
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
}
