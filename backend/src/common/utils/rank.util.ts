/**
 * Largest first. While one row's value is unknown (no exchange rate) none is ranked by it: placed
 * as 0 or as a partial sum it would read as small. `fallback` orders the rows then, and ties.
 */
export function rankKnown<T>(
  rows: Iterable<T>,
  value: (row: T) => number | null,
  fallback: (a: T, b: T) => number,
): T[] {
  const list = [...rows];
  const known = list.every(row => value(row) !== null);
  return list.sort(
    (a, b) => (known ? (value(b) as number) - (value(a) as number) : 0) || fallback(a, b),
  );
}
