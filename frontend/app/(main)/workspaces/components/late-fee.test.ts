import { describe, expect, it } from 'vitest';
import { readLateFee } from './late-fee';

describe('a late fee typed as a percentage', () => {
  it.each([
    ['1,5%', 1.5],
    ['2 %', 2],
    ['1.5', 1.5],
    ['', 0],
  ])('reads "%s" as %s', (typed, percent) => {
    expect(readLateFee(typed)).toBe(percent);
  });
});
