import { describe, expect, it } from 'vitest';
import { minorUnitsOf } from './currency';

describe('minorUnitsOf', () => {
  it('knows each currency’s own digits', () => {
    expect(minorUnitsOf('EUR')).toBe(2);
    expect(minorUnitsOf('JPY')).toBe(0);
    expect(minorUnitsOf('KWD')).toBe(3);
  });
});
