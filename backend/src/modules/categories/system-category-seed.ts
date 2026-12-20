import type { Repository } from 'typeorm';
import { BUSINESS_ONLY_CATEGORY_KEYS } from '../../contracts';
import { Category, CategorySource } from '../../entities/category.entity';
import { DEFAULT_SYSTEM_CATEGORIES } from './system-categories';

/**
 * Gives a workspace its system categories, adopting a user's own category of the
 * same name. A new Home workspace (`home`) gets the business-only ones turned off.
 */
export async function seedSystemCategories(
  repository: Repository<Category>,
  workspaceId: string,
  userId: string | undefined,
  home: boolean,
): Promise<void> {
  for (const { key, name, type } of DEFAULT_SYSTEM_CATEGORIES) {
    const existing =
      (await repository.findOne({ where: { workspaceId, systemKey: key } })) ??
      (await repository.findOne({ where: { workspaceId, name, type } }));

    if (existing && !existing.systemKey) {
      // The user's own "Groceries" takes the role instead of a second one.
      await repository.update({ id: existing.id, workspaceId }, { systemKey: key });
    } else if (!existing) {
      const category = repository.create({
        workspaceId,
        userId,
        name,
        type,
        systemKey: key,
        isSystem: true,
        source: CategorySource.SYSTEM,
        isEnabled: !(home && BUSINESS_ONLY_CATEGORY_KEYS.includes(key)),
      });
      await repository.save(category);
    }
  }
}
