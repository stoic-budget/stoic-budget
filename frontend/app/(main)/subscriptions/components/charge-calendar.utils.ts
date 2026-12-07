/** Whether a cell is the largest charge in its month column, so it can print bold. */
export const isPeakAmount = (amount: number, monthPeak: number): boolean =>
  amount > 0 && monthPeak > 0 && amount === monthPeak;

/** The largest single charge in each month, used to scale that column's tint. */
export const monthPeaks = (
  rows: { amounts: readonly (number | null)[] }[],
  months: number,
): number[] =>
  Array.from({ length: months }, (_, index) =>
    rows.reduce((peak, row) => Math.max(peak, row.amounts[index] ?? 0), 0),
  );

/** What each month adds up to over these rows; null once one of its charges has no rate. */
export const monthTotalsOf = (
  rows: { amounts: readonly (number | null)[] }[],
  months: number,
): (number | null)[] =>
  Array.from({ length: months }, (_, index) =>
    rows.some(row => row.amounts[index] === null)
      ? null
      : rows.reduce((sum, row) => sum + (row.amounts[index] ?? 0), 0),
  );

/** The calendar with only the subscriptions the toolbar leaves visible, its totals recomputed. */
export const visibleChargeCalendar = <
  C extends {
    months: readonly string[];
    rows: readonly { subscriptionId: string; amounts: readonly (number | null)[] }[];
  },
>(
  calendar: C,
  visible: readonly { id: string }[],
) => {
  const ids = new Set(visible.map(item => item.id));
  const rows = calendar.rows.filter(row => ids.has(row.subscriptionId));
  return { ...calendar, rows, monthTotals: monthTotalsOf(rows, calendar.months.length) };
};
