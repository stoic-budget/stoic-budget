type ColumnMapping = Record<string, number>;

const text = (cell: unknown) => String(cell ?? '').trim();

/** A header that finds a transaction table: a date column and a money column. */
const findsTable = (mapping: ColumnMapping) =>
  mapping.date !== undefined &&
  (mapping.debit !== undefined || mapping.credit !== undefined || mapping.amount !== undefined);

/**
 * A parent cell merged over columns the row below names: the cell has a
 * sub-label, and so has the blank parent cell right after it ("Amount (EUR)" and
 * a blank, over "Debit | Credit").
 */
const hasMergedParent = (parent: string[], sub: string[]) =>
  parent.some((cell, column) => cell && sub[column] && !parent[column + 1] && sub[column + 1]);

/**
 * A header in two rows (#1772): a cell merged over several columns names them
 * in the upper row ("Amount (EUR)") and the row below names each one ("Debit |
 * Credit"). Read alone, the upper row misses those columns and the lower one is
 * taken for data. The lower row is replaced by the two read as one: each
 * column by its sub-label, else by the upper row's cell ("Booking date" merged
 * down). The upper row stays above it, so a currency it states is still seen
 * and no row moves. A pair counts only when the lower row is all words, a
 * parent is merged over columns it names, the lower row finds no table alone,
 * and the two together find one with more columns than the upper row. A title
 * over a full header is no pair: that header finds the table alone.
 */
export function joinTwoRowHeader<T>(
  rows: T[][],
  mapColumns: (headers: string[]) => ColumnMapping,
  maxScan = 40,
): (T | string)[][] {
  const mapped = (cells: string[]) => mapColumns(cells.map(cell => cell.toLowerCase()));
  for (let index = 0; index + 1 < Math.min(rows.length, maxScan); index++) {
    const width = Math.max(rows[index]?.length ?? 0, rows[index + 1]?.length ?? 0);
    const parent = Array.from({ length: width }, (_, column) => text(rows[index]?.[column]));
    const sub = Array.from({ length: width }, (_, column) => text(rows[index + 1]?.[column]));
    const subCells = sub.filter(Boolean);
    if (parent.filter(Boolean).length < 2 || subCells.some(cell => /\d/.test(cell))) continue;
    if (!hasMergedParent(parent, sub) || findsTable(mapped(sub))) continue;
    const labels = sub.map((cell, column) => cell || parent[column]);
    const joined = mapped(labels);
    const upper = mapped(parent);
    const upperScore = findsTable(upper) ? Object.keys(upper).length : 0;
    if (!findsTable(joined) || Object.keys(joined).length <= upperScore) continue;
    return rows.map((row, at) => (at === index + 1 ? labels : row));
  }
  return rows;
}
