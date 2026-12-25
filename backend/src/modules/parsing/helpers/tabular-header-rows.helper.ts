import { tabularAmount } from './tabular-amount.helper';

type ColumnMapping = Record<string, number>;

const text = (cell: unknown) => String(cell ?? '').trim();

/** A header that finds a transaction table: a date column and a money column. */
const findsTable = (mapping: ColumnMapping) =>
  mapping.date !== undefined &&
  (mapping.debit !== undefined || mapping.credit !== undefined || mapping.amount !== undefined);

/**
 * A cell of a transaction row: a number, a date, or a figure or date written
 * without a letter ("-41.00", "02.03.2026"). "DE00 0000" or "Period 01.03" is not one.
 */
const isDataCell = (cell: unknown) =>
  typeof cell === 'number' ||
  cell instanceof Date ||
  (typeof cell === 'string' && /\d/.test(cell) && !/\p{L}/u.test(cell));

/**
 * The parts a money heading splits into, as whole cells: the debit and credit
 * words the column guesser knows ("Debit", "Money out", "Дебет"), optionally
 * followed by "amount" or a currency in brackets ("Debit amount", "Credit (EUR)").
 * "Direct debit" or "Cash deposit" is text, not a part.
 */
const part = (words: string) =>
  new RegExp(`^(?:${words})(?:\\s+amount)?(?:\\s*\\([^)]*\\))?$`, 'iu');
const DEBIT_PART = part('debits?|withdrawals?|charges|money out|paid out|£ out|debe|дебет|расход');
const CREDIT_PART = part('credits?|deposits?|money in|paid in|£ in|haber|кредит|приход');
/** The parts a date heading splits into: a date ("Value date", "Buchungsdatum") or a time. */
const DATE_PART =
  /^(?:(?:booking|value|transaction|posting|operation|entry)\s+)?(?:date|дата|fecha|data|datum)$|^(?:buchungs|valuta|wert)datum$/iu;
const TIME_PART = /^(?:time|zeit|uhrzeit|время|hora|heure|ora|tijd|czas)$/iu;

/** What a title word names ("Account", "Bank"): such a cell is no heading merged down. */
const TITLE_KINDS = ['account', 'bank', 'bin'];

type Kind = 'money' | 'date';

/** Whether the lower cells under a spanning heading are exactly its parts. */
function splitsInto(kind: Kind, cells: string[]): boolean {
  if (kind === 'money') {
    return (
      cells.length === 2 &&
      cells.filter(cell => DEBIT_PART.test(cell)).length === 1 &&
      cells.filter(cell => CREDIT_PART.test(cell)).length === 1
    );
  }
  return cells.every(cell => DATE_PART.test(cell) || TIME_PART.test(cell));
}

/**
 * The lower row's labels when it only splits the upper row's headings into
 * their parts, else null. A money or date heading that spans blank cells must
 * have exactly its parts under it; every other lower cell is blank or a heading
 * of its own, and a blank one takes the upper cell merged down to it, unless
 * that cell is a title word.
 */
function refinedLabels(
  parent: string[],
  sub: string[],
  mapped: (cells: string[]) => ColumnMapping,
): { labels: string[]; sides: number[] } | null {
  const labels = sub.slice();
  const spanned = new Set<number>();
  const sides: number[] = [];
  for (let start = 0; start < parent.length; start++) {
    if (!parent[start]) continue;
    const heading = mapped([parent[start]]);
    const kind: Kind | null =
      heading.amount !== undefined ? 'money' : heading.date !== undefined ? 'date' : null;
    let end = start;
    while (end + 1 < parent.length && !parent[end + 1] && sub[end + 1]) end++;
    if (!kind || end === start) continue;
    const cells = sub.slice(start, end + 1);
    if (!splitsInto(kind, cells)) return null;
    for (let column = start; column <= end; column++) spanned.add(column);
    if (kind === 'money') sides.push(start, end);
  }
  if (spanned.size === 0) return null;
  for (let column = 0; column < sub.length; column++) {
    if (spanned.has(column)) continue;
    if (sub[column]) {
      if (Object.keys(mapped([sub[column]])).length === 0 && !TIME_PART.test(sub[column])) {
        return null;
      }
    } else if (parent[column]) {
      const kinds = Object.keys(mapped([parent[column]]));
      if (kinds.some(kind => TITLE_KINDS.includes(kind))) return null;
      labels[column] = parent[column];
    }
  }
  return { labels, sides };
}

/** Data rows looked at to see that a joined side column carries money. */
const DATA_SAMPLE = 50;

/**
 * A header in two rows (#1772): a money heading merged over two columns
 * ("Amount (EUR)") with "Debit | Credit" under it, or a date heading over
 * "Date | Time". Read alone, the upper row misses those columns and the lower
 * one is taken for data. The lower row is replaced by the two read as one; the
 * upper row stays above it, so a currency it states is still seen and no row
 * moves.
 *
 * Only a refinement is joined: the lower row may split a recognised heading
 * into its known parts, and nothing else. The merge list is not read: a merge
 * is the shape it leaves, a filled cell then blank ones, which a CSV keeps too.
 * The scan stops at the first transaction row and after the first row that
 * finds the table alone, so nothing under a header is read as one. A joined
 * Debit or Credit column must hold a figure in the first rows below it;
 * otherwise the header is left as it was (a month with only debits included).
 */
export function joinTwoRowHeader<T>(
  rows: T[][],
  mapColumns: (headers: string[]) => ColumnMapping,
  maxScan = 40,
): (T | string)[][] {
  const mapped = (cells: string[]) => mapColumns(cells.map(cell => cell.toLowerCase()));
  const cellsOf = (row: T[] | undefined, width: number) =>
    Array.from({ length: width }, (_, column) => text(row?.[column]));
  for (let index = 0; index + 1 < Math.min(rows.length, maxScan); index++) {
    const [upper, lower] = [rows[index], rows[index + 1]];
    if (upper?.some(isDataCell)) break;
    const width = Math.max(upper?.length ?? 0, lower?.length ?? 0);
    const parent = cellsOf(upper, width);
    const refined = refinedLabels(parent, cellsOf(lower, width), mapped);
    // Each joined side column must hold a figure below: a header that says
    // "Debit | Credit" over signed amounts and "EUR" is not believed.
    const data = rows.slice(index + 2, index + 2 + DATA_SAMPLE);
    const sidesHoldMoney = refined?.sides.every(column =>
      data.some(row => tabularAmount(row?.[column]) !== null),
    );
    if (refined && sidesHoldMoney && findsTable(mapped(refined.labels))) {
      const { labels } = refined;
      return rows.map((row, at) => (at === index + 1 ? labels : row));
    }
    // The table's own header is found: what follows is data.
    if (findsTable(mapped(parent))) break;
  }
  return rows;
}
