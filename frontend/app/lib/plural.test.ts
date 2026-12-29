import { describe, expect, it } from 'vitest';
import { plural } from './plural';

const forms = { one: '{{count}} one', few: '{{count}} few', many: '{{count}} many' };

describe('plural', () => {
  it('takes the dual for 2 in Slovenian when there is one', () => {
    expect(plural('sl', 2, { ...forms, two: '{{count}} two' })).toBe('2 two');
    expect(plural('hsb', 2, { ...forms, two: '{{count}} two' })).toBe('2 two');
  });

  it('reads 2 like few when no dual is given', () => {
    expect(plural('sl', 2, forms)).toBe('2 few');
    expect(plural('hsb', 2, forms)).toBe('2 few');
  });

  it('leaves the dual alone in languages without one', () => {
    expect([1, 2, 5].map(count => plural('ru', count, { ...forms, two: '{{count}} two' }))).toEqual([
      '1 one',
      '2 few',
      '5 many',
    ]);
    expect(plural('en', 2, { ...forms, two: '{{count}} two' })).toBe('2 many');
  });
});
