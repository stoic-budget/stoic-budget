import { addDays, addMonthsClamped, localDay, toDay } from '../../../src/contracts/money/day';

/** Run in UTC, UTC+14 and UTC−11: the same answers in all three. */
describe('money core: a day does not depend on where the server stands', () => {
  // Local midnight is the previous day in UTC east of it, 23:30 the next day west of it.
  it.each([
    [new Date(2026, 0, 31, 0, 30), '2026-01-31'],
    [new Date(2026, 0, 31, 23, 30), '2026-01-31'],
    [new Date(2026, 11, 31, 23, 59), '2026-12-31'],
    [new Date(2027, 0, 1, 0, 0), '2027-01-01'],
  ])('names the local day of %s as %s', (instant, day) => {
    expect(localDay(instant)).toBe(day);
  });

  it('names the UTC day of an instant that is already the next day east of UTC', () => {
    // 12:00 UTC is 02:00 the next day at UTC+14: a day read with local parts would move.
    expect(toDay(new Date('2026-03-29T12:00:00.000Z'))).toBe('2026-03-29');
    expect(toDay(new Date('2026-03-29T23:30:00.000Z'))).toBe('2026-03-29');
  });

  it('steps over the nights the clocks change', () => {
    // Berlin and New York change in March and October (23 and 25 hours long).
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
    expect(addDays('2026-10-31', 2)).toBe('2026-11-02');
    expect(addMonthsClamped('2026-01-31', 2)).toBe('2026-03-31');
  });

  it('keeps a written day and steps it without a clock', () => {
    expect(toDay('2026-03-29')).toBe('2026-03-29');
    expect(toDay(new Date('2026-03-29T00:00:00.000Z'))).toBe('2026-03-29');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
  });
});
