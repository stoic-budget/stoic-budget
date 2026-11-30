import type { UpdateCategoryBody } from '../../contracts';

/** Columns an update may not empty: a null sent for them leaves them as they are. */
const REQUIRED_CATEGORY_FIELDS: ReadonlySet<string> = new Set([
  'name',
  'type',
  'isEnabled',
  'taxRelevant',
]);

/**
 * What an update changes. null clears what may be empty (parent, colour, icon,
 * the judgements); on a required column it can only mean "leave it", and
 * saving it failed NOT NULL.
 */
export function categoryChangesOf(updateDto: UpdateCategoryBody): UpdateCategoryBody {
  return Object.fromEntries(
    Object.entries(updateDto).filter(
      ([key, value]) => !(value === null && REQUIRED_CATEGORY_FIELDS.has(key)),
    ),
  ) as UpdateCategoryBody;
}
