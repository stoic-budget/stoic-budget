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
    const added = withShownCategoryNames({ results: [], categories, needle: 'zeta', adding: true, shownName });
    expect(added).toHaveLength(5);

    const sorted = withShownCategoryNames({
      results: [],
      categories: [system('g', 'Gamma Fees'), system('b', 'Beta Fees')],
      needle: 'eta',
      adding: true,
      shownName,
    });
    expect(sorted.map(result => result.title)).toEqual(['Eta', 'Theta']);
  });

  it('adds nothing whose shown name is its stored one: the server already searched that', () => {
    const own = { id: 'u', name: 'Alpha Fees', source: 'user' as const, isSystem: false };
    expect(withShownCategoryNames({ results: [], categories: [own], needle: 'alpha', adding: true, shownName })).toEqual([]);
  });

  it('adds nothing before the server has answered for the text', () => {
    const categories = [system('a', 'Alpha Fees')];
    expect(
      withShownCategoryNames({ results: [], categories, needle: 'zeta', adding: false, shownName }),
    ).toEqual([]);
  });

  it('leaves a found name as stored while the list does not say it is a system one', () => {
    const found = {
      kind: 'category' as const,
      id: 'x',
      title: 'Alpha Fees',
      subtitle: null,
      href: '/categories',
      document: null,
      transaction: null,
    };
    const [row] = withShownCategoryNames({
      results: [found],
      categories: [],
      needle: 'alpha',
      adding: true,
      shownName,
    });
    expect(row.title).toBe('Alpha Fees');
  });
});
