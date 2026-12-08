import { describe, expect, it } from 'vitest';
import {
  convertOrNull,
  skipWhenUnrated,
  UnratedRowsError,
} from '../../../../src/modules/insights/analyzers/unrated-rows';

describe('unrated rows in insights', () => {
  it('gives no insights, not a wrong figure, when an analyzer met a currency with no rate', async () => {
    const failing = Promise.reject(new UnratedRowsError('XTS'));
    await expect(skipWhenUnrated(failing)).resolves.toEqual([]);
  });

  it('lets every other failure through', async () => {
    await expect(skipWhenUnrated(Promise.reject(new Error('db down')))).rejects.toThrow('db down');
  });

  it('turns one unrated row into null and leaves the others', () => {
    const convert = (row: { c: string }, amount: string | number) => {
      if (row.c === 'XTS') throw new UnratedRowsError('XTS');
      return Number(amount) * 2;
    };
    expect(convertOrNull(convert, { c: 'USD' }, 5)).toBe(10);
    expect(convertOrNull(convert, { c: 'XTS' }, 5)).toBeNull();
  });
});
