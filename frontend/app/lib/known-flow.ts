/** A day of the dashboard's cash flow with income and expense known. */
export type KnownFlowDay = {
  date: string;
  income: number;
  expense: number;
  /** Null when a budget's rate is missing: the day's money is known, its budgeted share is not. */
  budgeted: number | null;
};

type FlowDay = {
  date: string;
  income: number | null;
  expense: number | null;
  budgeted: number | null;
};

/**
 * The days as numbers, or none at all while any of them holds a row without an
 * exchange rate: the rest would add up to less than was earned and spent.
 */
export function knownFlow(days: ReadonlyArray<FlowDay>): KnownFlowDay[] {
  const known = days.filter(
    (day): day is KnownFlowDay => day.income !== null && day.expense !== null,
  );
  return known.length === days.length ? known : [];
}
