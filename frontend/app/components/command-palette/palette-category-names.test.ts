import { describe, expect, it } from 'vitest';
import { withShownCategoryNames } from './palette-category-names';

/** Invented system names and their shown form in an invented reader's language. */
const SHOWN: Record<string, string> = { 'Alpha Fees': 'Zeta', 'Beta Fees': 'Eta', 'Gamma Fees': 'Theta' };
const shownName = ({ name, source }: { name: string; source?: string }): string =>
  source === 'user' ? name : (SHOWN[name] ?? name);
const system = (id: string, name: string) => ({ id, name, source: 'system' as const, isSystem: true });

describe('withShownCategoryNames', () => {
  it('adds at most five categories, sorted by the name shown', () => {
    const categories = Array.from({ length: 7 }, (_, index) => system(`c${index}`, 'Alpha Fees'));
    const added = withShownCategoryNames({ results: [], categories, needle: 'zeta', shownName });
    expect(added).toHaveLength(5);

    const sorted = withShownCategoryNames({
      results: [],
      categories: [system('g', 'Gamma Fees'), system('b', 'Beta Fees')],
      needle: 'eta',
      shownName,
    });
    expect(sorted.map(result => result.title)).toEqual(['Eta', 'Theta']);
  });

  it('adds nothing whose shown name is its stored one: the server already searched that', () => {
    const own = { id: 'u', name: 'Alpha Fees', source: 'user' as const, isSystem: false };
    expect(withShownCategoryNames({ results: [], categories: [own], needle: 'alpha', shownName })).toEqual([]);
  });
});
