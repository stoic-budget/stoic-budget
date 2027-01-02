import { ConflictException } from '@nestjs/common';
import { Not, Raw, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import type { Category, CategoryType } from '../../entities/category.entity';

/**
 * A category name is taken whatever its case, as payee and tag names are:
 * imports match names without case, so "food" beside "Food" would be a second
 * category that no import ever fills. `exceptId` is the category being renamed,
 * which may change the case of its own name.
 */
export async function assertCategoryNameFree(
  categories: Repository<Category>,
  workspaceId: string,
  name: string,
  type: CategoryType,
  exceptId?: string,
): Promise<void> {
  const taken = await categories.findOne({
    where: {
      workspaceId,
      type,
      name: Raw(alias => `LOWER(${alias}) = LOWER(:name)`, { name }),
      ...(exceptId ? { id: Not(exceptId) } : {}),
    },
    select: { id: true },
  });
  if (taken) {
    throw new ConflictException(appError('CATEGORY_NAME_TAKEN'));
  }
}
