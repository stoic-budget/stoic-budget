import { translateErrorCode } from '@/app/lib/api-error';
import type { CategoryItem } from '@/app/lib/contracts';
import { getCategoryDisplayName } from '@/app/lib/statement-categories';

export type Category = CategoryItem;

export interface CategoryRowActions {
  onEdit: (category: Category) => void;
  onToggle: (category: Category) => void;
  onDelete: (category: Category) => void;
  onMerge: (category: Category) => void;
}

export interface CategoryLabels {
  name: string;
  lastActivity: string;
  never: string;
  usesOne: string;
  usesMany: string;
  disabled: string;
  system: string;
  parsing: string;
  menu: string;
  edit: string;
  enable: string;
  disable: string;
  delete: string;
  search: string;
}

export const formatUses = (labels: CategoryLabels, count: number): string =>
  (count === 1 ? labels.usesOne : labels.usesMany).replace('{count}', String(count));

/**
 * Why a category with subcategories can be neither deleted nor merged (#1727), in the words
 * the server uses for the same refusal; undefined when it has none.
 */
export function subcategoryRefusal(category: Category | null, locale: string): string | undefined {
  const names = (category?.children ?? [])
    .map(child => getCategoryDisplayName(child, locale))
    .sort((a, b) => a.localeCompare(b, locale))
    .join(', ');
  if (!(category && names)) return undefined;
  const name = getCategoryDisplayName(category, locale);
  return translateErrorCode('CATEGORY_HAS_SUBCATEGORIES', { name, names }) ?? names;
}
