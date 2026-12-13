import { describe, expect, it, vi } from 'vitest';
import type { CategorizationRule } from '@/entities/categorization-rule.entity';
import {
  RuleCategoryRemovalListener,
  resultHasEffect,
} from '@/modules/classification/services/rule-category-removal.listener';

const PETS = 'category-pets';

function listenerWith(rules: Array<Partial<CategorizationRule>>) {
  const builder = {
    where: vi.fn(() => builder),
    andWhere: vi.fn(() => builder),
    getMany: vi.fn(async () => rules),
  };
  const repository = {
    createQueryBuilder: vi.fn(() => builder),
    save: vi.fn(async (saved: unknown) => saved),
  };
  return {
    listener: new RuleCategoryRemovalListener(repository as never),
    repository,
    builder,
  };
}

const event = (action: 'created' | 'updated' | 'deleted') => ({
  workspaceId: 'ws-1',
  actorId: 'user-1',
  actorName: 'Member One',
  action,
  categoryId: PETS,
  categoryName: 'Pets',
});

describe('RuleCategoryRemovalListener', () => {
  // #1362: "Kiosk → Pets" stayed active after Pets was deleted and applied to nothing.
  it('switches off a rule that only filed into the deleted category', async () => {
    const rule = { name: 'Kiosk', isActive: true, result: { categoryId: PETS } };
    const { listener, repository, builder } = listenerWith([rule]);

    await listener.onCategoryChanged(event('deleted'));

    expect(builder.where).toHaveBeenCalledWith('rule.workspaceId = :workspaceId', {
      workspaceId: 'ws-1',
    });
    expect(rule).toMatchObject({ isActive: false, result: {} });
    expect(repository.save).toHaveBeenCalledWith([rule]);
  });

  it('keeps a rule that still adds a tag, without the category', async () => {
    const rule = { isActive: true, result: { categoryId: PETS, tagIds: ['tag-1'] } };
    const { listener } = listenerWith([rule]);

    await listener.onCategoryChanged(event('deleted'));

    expect(rule).toMatchObject({ isActive: true, result: { tagIds: ['tag-1'] } });
  });

  it('leaves rules alone when a category is only renamed', async () => {
    const { listener, repository } = listenerWith([]);

    await listener.onCategoryChanged(event('updated'));

    expect(repository.createQueryBuilder).not.toHaveBeenCalled();
  });
});

describe('resultHasEffect', () => {
  it.each([
    [{}, false],
    [{ tagIds: [] }, false],
    [{ excludeFromBudgets: false }, false],
    [{ comment: '' }, false],
    [{ excludeFromBudgets: true }, true],
    [{ ownerMemberId: null }, true],
    [{ payeeId: 'payee-1' }, true],
  ])('%j → %s', (result, expected) => {
    expect(resultHasEffect(result)).toBe(expected);
  });
});
