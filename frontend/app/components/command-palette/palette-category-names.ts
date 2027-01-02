import type { StatementCategorySource } from '@/app/lib/statement-categories';
import type { SearchResult } from './use-palette-sections';

/** At most this many categories the server did not find are added, as it sends at most five. */
const ADDED_CATEGORIES = 5;

/** What decides a category's shown name: a system one is translated, the user's own is not. */
type NamedCategory = {
  id: string;
  name: string;
  source?: StatementCategorySource;
  isSystem?: boolean;
};

/**
 * Found categories under the name the app shows them by. System categories
 * are stored by their English name, which is all the server searches, so a
 * category whose shown name holds the needle is added here (#2168).
 */
export function withShownCategoryNames({
  results,
  categories,
  needle,
  adding,
  shownName,
}: {
  results: readonly SearchResult[];
  categories: readonly NamedCategory[];
  /** The typed text, lower case. */
  needle: string;
  /** Whether the server has answered for `needle`: added rows wait for it, so none lands above the cursor later. */
  adding: boolean;
  /** `getCategoryDisplayName` with the reader's locale. */
  shownName: (category: Pick<NamedCategory, 'name' | 'source' | 'isSystem'>) => string;
}): SearchResult[] {
  const byId = new Map(categories.map(category => [category.id, category]));
  const named = results.map(result =>
    result.kind === 'category'
      ? // Until the list says it is a system one, a name stays as stored: it may be the user's own.
        {
          ...result,
          title: shownName(byId.get(result.id) ?? { name: result.title, source: 'user' }),
        }
      : result,
  );
  const listed = new Set(named.filter(r => r.kind === 'category').map(r => r.id));
  const added = (adding ? categories : [])
    .filter(category => !listed.has(category.id))
    .map(category => ({ category, title: shownName(category) }))
    .filter(
      ({ category, title }) => title !== category.name && title.toLowerCase().includes(needle),
    )
    .sort((a, b) => a.title.localeCompare(b.title))
    .slice(0, ADDED_CATEGORIES)
    .map(({ category, title }) => ({
      kind: 'category' as const,
      id: category.id,
      title,
      subtitle: null,
      href: '/categories',
      document: null,
      transaction: null,
    }));
  return [...named, ...added];
}
