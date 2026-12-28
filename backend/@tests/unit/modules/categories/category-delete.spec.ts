import type { Category } from '@/entities/category.entity';
import { deleteCategory } from '@/modules/categories/category-delete';
import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

const parent = {
  id: 'cat-parent',
  name: 'Hobbies Parent',
  workspaceId: 'ws-1',
  isSystem: false,
  children: [],
} as unknown as Category;

/** What Postgres answers when a row of `categories` still names the deleted one as its parent. */
const parentReference = Object.assign(new Error('update or delete on table "categories"'), {
  driverError: { code: '23503', table: 'categories' },
});

const managerFailingWith = (error: Error, children: Array<{ name: string }>) => {
  const query = vi.fn(async () => children);
  const manager = {
    transaction: vi.fn(async () => {
      throw error;
    }),
    query,
  } as unknown as EntityManager;
  return { manager, query };
};

describe('deleteCategory', () => {
  it('names a subcategory added after the category was read, instead of "still in use"', async () => {
    const { manager, query } = managerFailingWith(parentReference, [
      { name: 'Hobbies Other Child' },
      { name: 'Hobbies Child' },
    ]);

    const refusal = await deleteCategory(manager, parent).catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(ConflictException);
    expect((refusal as ConflictException).getResponse()).toMatchObject({
      code: 'CATEGORY_HAS_SUBCATEGORIES',
      params: { name: 'Hobbies Parent', names: 'Hobbies Child, Hobbies Other Child' },
    });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('parent_id = $1 AND workspace_id = $2'), [
      'cat-parent',
      'ws-1',
    ]);
  });

  it('passes on any other failure as it was', async () => {
    const other = Object.assign(new Error('connection lost'), { driverError: { code: '08006' } });
    const { manager, query } = managerFailingWith(other, []);

    await expect(deleteCategory(manager, parent)).rejects.toBe(other);
    expect(query).not.toHaveBeenCalled();
  });

  it('passes the database refusal on when the subcategory is gone again', async () => {
    const { manager } = managerFailingWith(parentReference, []);

    await expect(deleteCategory(manager, parent)).rejects.toBe(parentReference);
  });
});
