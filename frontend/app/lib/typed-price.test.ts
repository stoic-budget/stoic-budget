import { describe, expect, it } from 'vitest';
import { readTypedNumber, readTypedPrice, typedDecimalText } from './typed-price';

describe('a decimal as typed', () => {
  it.each([
    ['31,1', 31.1],
    ['0,999', 0.999],
    ['0,125', 0.125],
    ['12,50', 12.5],
    ['1500', 1500],
    ['2.5', 2.5],
  ])('reads "%s" as %s', (typed, number) => {
    expect(readTypedNumber(typed)).toBe(number);
  });

  it.each(['1,500', 'abc', '1,2,3', '1e999'])('does not guess "%s"', typed => {
    expect(readTypedNumber(typed)).toBeNull();
  });

  it('tells an empty field from an unreadable one', () => {
    expect(readTypedNumber('  ')).toBeUndefined();
    expect(readTypedPrice('')).toBeUndefined();
  });

  it('refuses a negative price but not a missing one', () => {
    expect(readTypedPrice('-1')).toBeNull();
    expect(readTypedPrice('0,125')).toBe(0.125);
  });

  it('hands on the text with a dot, digit for digit', () => {
    expect(typedDecimalText('0,10000001')).toBe('0.10000001');
    expect(typedDecimalText('3,5')).toBe('3.5');
  });
});
