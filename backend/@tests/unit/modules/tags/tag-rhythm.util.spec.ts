import { byYear, daysBetween, tagRhythm } from '@/modules/tags/tag-rhythm.util';

describe('tag rhythm', () => {
  it('counts whole days across a month and a year', () => {
    expect(daysBetween('2025-12-30', '2026-01-02')).toBe(3);
  });

  it('has nothing to say about a tag never used', () => {
    expect(tagRhythm([], '2026-02-11')).toEqual({ daysSinceLast: null, longestGapDays: null });
  });

  it('counts the time since the last use as a break too, when it is the longest', () => {
    expect(tagRhythm(['2026-01-01', '2026-01-02'], '2026-02-11')).toEqual({
      daysSinceLast: 40,
      longestGapDays: 40,
    });
  });

  it('reads a row dated ahead as used today, and repeats once', () => {
    expect(tagRhythm(['2026-03-01', '2026-02-01', '2026-02-01'], '2026-02-11')).toEqual({
      daysSinceLast: 0,
      longestGapDays: 10,
    });
  });

  it('sums each calendar year, oldest first', () => {
    expect(
      byYear([
        { day: '2026-01-01', amount: 1.005, count: 1 },
        { day: '2024-05-05', amount: 2, count: 2 },
      ]),
    ).toEqual([
      { year: 2024, amount: 2, count: 2 },
      // 1.005 is a tie: half away from zero (Math.round gave 1).
      { year: 2026, amount: 1.01, count: 1 },
    ]);
  });
});
