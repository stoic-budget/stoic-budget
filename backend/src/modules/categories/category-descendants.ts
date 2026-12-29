import type { Repository } from 'typeorm';
import type { Category } from '../../entities';

/** The category and every category below it, within the workspace. */
export async function categoryWithDescendants(
  categoryRepository: Repository<Category>,
  workspaceId: string,
  categoryId: string,
): Promise<string[]> {
  const categories = await categoryRepository.find({
    where: { workspaceId },
    select: { id: true, parentId: true },
  });
  const ids = [categoryId];
  for (let index = 0; index < ids.length; index++) {
    for (const category of categories) {
      if (category.parentId === ids[index] && !ids.includes(category.id)) ids.push(category.id);
    }
  }
  return ids;
}
