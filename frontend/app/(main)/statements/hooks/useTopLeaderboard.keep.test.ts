import { describe, expect, it } from 'vitest';
import { keepsPlaceholder } from './useTopLeaderboard';

const key = (groupBy: string, type: string) => ['reports', 'top-leaderboard', 'ws-1', { groupBy, type }];

describe('keepsPlaceholder', () => {
  it('keeps the previous table of the same workspace, group and type', () => {
    expect(keepsPlaceholder(key('category', 'expense'), 'ws-1', 'category', 'expense')).toBe(true);
  });
  it('drops it when Spend turns into Income', () => {
    expect(keepsPlaceholder(key('category', 'expense'), 'ws-1', 'category', 'income')).toBe(false);
  });
  it('drops it when another tab is opened', () => {
    expect(keepsPlaceholder(key('category', 'expense'), 'ws-1', 'tag', 'expense')).toBe(false);
  });
  it('drops it for another workspace or no previous answer', () => {
    expect(keepsPlaceholder(key('category', 'expense'), 'ws-2', 'category', 'expense')).toBe(false);
    expect(keepsPlaceholder(undefined, 'ws-1', 'category', 'expense')).toBe(false);
  });
});
