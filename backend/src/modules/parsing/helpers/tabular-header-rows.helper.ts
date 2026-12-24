type ColumnMapping = Record<string, number>;

const text = (cell: unknown) => String(cell ?? '').trim();

/** A header that finds a transaction table: a date column and a money column. */
const findsTable = (mapping: ColumnMapping) =>
  mapping.date !== undefined &&
  (mapping.debit !== undefined || mapping.credit !== undefined || mapping.amount !== undefined);

const score = (mapping: ColumnMapping) => (findsTable(mapping) ? Object.keys(mapping).length : 0);

/**
 * Columns a filled top cell spans: itself and the blank top cells right after
 * it under which the lower row names a column. More than one is the shape a
 * merged cell leaves ("Amount (EUR)" and a blank, over "Debit | Credit").
 */
function spanEnd(parent: string[], sub: string[], start: number): number {
  let end = start;
  while (end + 1 < parent.length && !parent[end + 1] && sub[end + 1]) end++;
  return end;
}

/**
 * The lower row has the shape of sub-labels: at least one filled top cell spans
 * columns the lower row names, and every lower label sits in such a span or
 * under a blank top cell, never alone under a heading of its own.
 */
function subLabelShape(parent: string[], sub: string[]): boolean {
  const spanned = new Set<number>();
  let spans = false;
  parent.forEach((cell, start) => {
    if (!cell) return;
    const end = spanEnd(parent, sub, start);
    if (end === start || !sub[start]) return;
    spans = true;
    for (let column = start; column <= end; column++) spanned.add(column);
  });
  return spans && sub.every((cell, column) => !(cell && parent[column]) || spanned.has(column));
}

/**
 * A header cell names one column: "Debit", "Date", "Time". A wrapped line of
 * text ("Direct debit account", "Bank account transfer details") names several.
 * "Debit amount" is one money column.
 */
function namesOneColumn(label: string, mapped: (cells: string[]) => ColumnMapping): boolean {
  const mapping = mapped([label]);
  const side = mapping.debit !== undefined || mapping.credit !== undefined;
  return Object.keys(mapping).filter(key => !(key === 'amount' && side)).length <= 1;
}

/**
 * A header in two rows (#1772): a cell merged over several columns names them
 * in the upper row ("Amount (EUR)") and the row below names each one ("Debit |
 * Credit"). Read alone, the upper row misses those columns and the lower one is
 * taken for data. The lower row is replaced by the two read as one: each
 * column by its lower label, else by the upper row's cell ("Booking date"
 * merged down). The upper row stays above it, so a currency it states is still
 * seen and no row moves.
 *
 * A merge is told by its shape (a filled top cell, then blank ones the lower row
 * names), which a CSV keeps too. Only rows above the table are looked at: the
 * scan stops at the first row that finds the table alone, so a wrapped line under
 * a transaction is never read as a header. Both rows are words only, each lower
 * label names one column, and the two together must name more columns than
 * either row alone.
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
    const words = [...parent, ...sub].every(cell => !/\d/.test(cell));
    if (
      words &&
      parent.filter(Boolean).length >= 2 &&
      subLabelShape(parent, sub) &&
      sub.every(cell => !cell || namesOneColumn(cell, mapped))
    ) {
      const labels = sub.map((cell, column) => cell || parent[column]);
      if (score(mapped(labels)) > Math.max(score(mapped(parent)), score(mapped(sub)))) {
        return rows.map((row, at) => (at === index + 1 ? labels : row));
      }
    }
    // The table's own header is found: what follows is data.
    if (findsTable(mapped(parent))) break;
  }
  return rows;
}
