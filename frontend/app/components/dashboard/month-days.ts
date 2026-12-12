/** Each day's total since the month began, up to the last day given. */
export function runningTotals<Day extends { date: string }>(
  days: Day[],
  pick: (point: Day) => number,
): Array<{ date: string; total: number }> {
  let total = 0;
  return days.map(point => {
    // Kept to four places: 0.1 + 0.2 - 0.3 must read as nothing, not as "−0.00".
    total = Math.round((total + pick(point)) * 10_000) / 10_000;
    return { date: point.date, total };
  });
}
