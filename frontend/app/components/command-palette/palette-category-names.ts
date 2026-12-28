import type { SearchResult } from './use-palette-sections';

/** At most this many categories the server did not find are added, as it sends at most five. */
const ADDED_CATEGORIES = 5;

/**
 * Found categories under the name the app shows them by. System categories
 * are stored by their English name, which is all the server searches, so a
 * category whose shown name holds the needle is added here (#2168).
 */
export function withShownCategoryNames({
  results,
  categories,
  needle,
  shownName,
}: {
  results: readonly SearchResult[];
  categories: ReadonlyArray<{ id: string; name: string }>;
  /** The typed text, lower case. */
  needle: string;
  shownName: (name: string) => string;
}): SearchResult[] {
  const named = results.map(result =>
    result.kind === 'category' ? { ...result, title: shownName(result.title) } : result,
  );
  const listed = new Set(named.filter(r => r.kind === 'category').map(r => r.id));
  const added = categories
    .filter(category => !listed.has(category.id))
    .filter(category => {
      const shown = shownName(category.name);
      return shown !== category.name && shown.toLowerCase().includes(needle);
    })
    .slice(0, ADDED_CATEGORIES)
    .map(category => ({
      kind: 'category' as const,
      id: category.id,
      title: shownName(category.name),
      subtitle: null,
      href: '/categories',
      document: null,
      transaction: null,
    }));
  return [...named, ...added];
}
