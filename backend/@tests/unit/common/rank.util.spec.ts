import { rankKnown } from '@/common/utils/rank.util';

const rows = [
  { name: 'b', value: 1 },
  { name: 'a', value: 5 },
];
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
const names = (list: Array<{ name: string }>) => list.map(row => row.name).join('');

describe('rankKnown', () => {
  it('ranks by value while every value is known', () => {
    expect(names(rankKnown([...rows, { name: 'c', value: 9 }], row => row.value, byName))).toBe('cab');
  });

  it('ranks none by value while one is unknown', () => {
    const list = [...rows, { name: 'c', value: null }];

    expect(names(rankKnown(list, row => row.value, byName))).toBe('abc');
    expect(names(rankKnown([{ name: 'a', value: null }, rows[0]], row => row.value, byName))).toBe('ab');
  });
});
