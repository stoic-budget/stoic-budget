import { describe, expect, it } from 'vitest';
import { imageSearchTerm } from './image-search-term';

describe('imageSearchTerm', () => {
  it('trims and cuts to 100 characters', () => {
    expect(imageSearchTerm('  Lisbon trip ')).toBe('Lisbon trip');
    expect(imageSearchTerm('a'.repeat(150))).toHaveLength(100);
  });

  it('drops an emoji the cut would split, so the term still goes into a URL', () => {
    const term = imageSearchTerm(`${'a'.repeat(99)}\u{1F6B2}`);

    expect(term).toBe('a'.repeat(99));
    expect(() => encodeURIComponent(term)).not.toThrow();
  });
});
