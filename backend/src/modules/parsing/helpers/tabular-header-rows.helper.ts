import { isMonthWord } from '../../../common/utils/document-date.util';
import { isBalanceLabel, isTotalsLabel } from './statement-balances.helper';
import { tabularAmount } from './tabular-amount.helper';

type ColumnMapping = Record<string, number>;

const text = (cell: unknown) => String(cell ?? '').trim();

/** A header that finds a transaction table: a date column and a money column. */
const findsTable = (mapping: ColumnMapping) =>
  mapping.date !== undefined &&
  (mapping.debit !== undefined || mapping.credit !== undefined || mapping.amount !== undefined);

/** A date written in figures ("02.03.2026", "2026-03-02 10:15"): no money figure. */
const DATE_SHAPED = /^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}(?:[\sT]\d{1,2}:\d{2}(?::\d{2})?)?$/;

/**
 * A date with the month in words, the word a real month name or abbreviation:
 * "02 Mar 2026", "02-Mar-26", "Mar 2, 2026", "3 марта 2026". "Card 12 3456" is none.
 */
const WORD_MONTH_DATES = [
  /^\d{1,2}[\s./-]*(\p{L}{3,12})\.?[\s./-]*\d{2,4}$/u,
  /^(\p{L}{3,12})\.?\s+\d{1,2},?\s+\d{4}$/u,
];

/** Text that is a date, in figures or with the month in words. */
const isDateText = (value: string) =>
  DATE_SHAPED.test(value.trim()) ||
  WORD_MONTH_DATES.some(pattern => {
    const month = pattern.exec(value.trim())?.[1];
    return month !== undefined && isMonthWord(month);
  });

/** A cell holding a date: a date, an XLSX serial day, or a date written out. */
const isDateCell = (cell: unknown) =>
  cell instanceof Date ||
  (typeof cell === 'number' && cell >= 15000 && cell <= 80000) ||
  (typeof cell === 'string' && isDateText(cell));

/**
 * A money figure in a cell, or null: "41.00", "-1 200,50", 13.5. A date is
 * none, though a number stays a figure even where it could be an XLSX day.
 */
const figureOf = (cell: unknown): number | null =>
  cell instanceof Date || (typeof cell === 'string' && isDateText(cell))
    ? null
    : tabularAmount(cell);

/**
 * A row that may move money: it has a date, and no cell names a balance or a
 * total ("Opening balance | 01.03.2026 | 1000.00", "Total | 31.03.2026 | 54.50").
 */
const isDatedRow = (row: unknown[] | undefined) =>
  (row ?? []).some(isDateCell) &&
  !(row ?? []).some(
    cell => typeof cell === 'string' && (isBalanceLabel(cell) || isTotalsLabel(cell)),
  );

/**
 * A transaction row: a dated row with a money figure beside its date. A lone
 * account number, or a period written in words and dates ("Period |
 * 01.03.2026 - 31.03.2026"), is not one.
 */
const isTransactionRow = (row: unknown[] | undefined) =>
  isDatedRow(row) &&
  (row ?? []).some(
    (cell, at) =>
      isDateCell(cell) &&
      (row ?? []).some((other, column) => column !== at && figureOf(other) !== null),
  );

/** An empty side: nothing, or a dash standing for nothing. */
const isBlank = (cell: unknown) => /^[-–—]?$/.test(text(cell));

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
 * of its own under a blank upper cell; under a filled one it is blank and takes
 * the upper cell merged down to it. A lower word under a filled upper cell
 * renames it ("Balance" over "Credits"): no split, no join.
 */
function refinedLabels(
  parent: string[],
  sub: string[],
  mapped: (cells: string[]) => ColumnMapping,
): { labels: string[]; pairs: [number, number][] } | null {
  const labels = sub.slice();
  const spanned = new Set<number>();
  const pairs: [number, number][] = [];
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
    if (kind === 'money') pairs.push([start, end]);
  }
  if (spanned.size === 0) return null;
  for (let column = 0; column < sub.length; column++) {
    if (spanned.has(column)) continue;
    if (sub[column]) {
      if (parent[column]) return null;
      if (Object.keys(mapped([sub[column]])).length === 0) return null;
    } else if (parent[column]) {
      labels[column] = parent[column];
    }
  }
  return { labels, pairs };
}

/**
 * What the dated rows say of a Debit | Credit pair: "money" when its two
 * columns hold figures or nothing and each row puts its figure on one side;
 * "empty" when no row has a figure there; "no" when a column holds text or
 * dates, when more than a quarter of the rows with a figure have one on both
 * sides (a signed amount and a running balance under the two words), or when
 * a column holds figures of both signs (a side is written unsigned or with one
 * sign). A zero or a dash is no figure on a side. Rows with no date, or that
 * name a balance or a total, are not read: a header repeated on a later page,
 * "Turnover | Turnover", "Closing balance | | EUR".
 */
function pairReading(data: unknown[][], [debit, credit]: [number, number]) {
  let filled = 0;
  let both = 0;
  const signs = [new Set<number>(), new Set<number>()];
  for (const row of data.filter(isDatedRow)) {
    const figures = [row?.[debit], row?.[credit]].map(cell => (isBlank(cell) ? 0 : figureOf(cell)));
    if (figures.includes(null)) return 'no';
    figures.forEach((figure, side) => {
      if (figure) signs[side].add(Math.sign(figure));
    });
    const sides = figures.filter(Boolean).length;
    if (sides > 0) filled++;
    if (sides === 2) both++;
  }
  if (filled === 0) return 'empty';
  const signed = signs.some(held => held.size === 2);
  return signed || both * 4 > filled ? 'no' : 'money';
}

/** The pairs hold money, every row read: one pair at least, none that holds anything else. */
const pairsHoldMoney = (data: unknown[][], pairs: [number, number][]) => {
  const readings = pairs.map(pair => pairReading(data, pair));
  // A date heading split alone ("Date | Time") has no pair to bear out.
  return pairs.length === 0 || (!readings.includes('no') && readings.includes('money'));
};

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
 * finds the table alone, so nothing under a header is read as one. Every row
 * below must bear the split out (see pairReading); otherwise the header is left
 * as it was.
 *
 * `headerIndex` is the joined row's index, null when nothing was joined: the
 * joined row is the header, though the upper row alone may score the same.
 */
export function joinTwoRowHeader<T>(
  rows: T[][],
  mapColumns: (headers: string[]) => ColumnMapping,
  maxScan = 40,
): { rows: (T | string)[][]; headerIndex: number | null } {
  const mapped = (cells: string[]) => mapColumns(cells.map(cell => cell.toLowerCase()));
  const cellsOf = (row: T[] | undefined, width: number) =>
    Array.from({ length: width }, (_, column) => text(row?.[column]));
  for (let index = 0; index + 1 < Math.min(rows.length, maxScan); index++) {
    const [upper, lower] = [rows[index], rows[index + 1]];
    if (isTransactionRow(upper)) break;
    const width = Math.max(upper?.length ?? 0, lower?.length ?? 0);
    const parent = cellsOf(upper, width);
    const refined = refinedLabels(parent, cellsOf(lower, width), mapped);
    // A header that says "Debit | Credit" over signed amounts and "EUR", or
    // over a balance, is not believed.
    if (
      refined &&
      findsTable(mapped(refined.labels)) &&
      pairsHoldMoney(rows.slice(index + 2), refined.pairs)
    ) {
      const { labels } = refined;
      return {
        rows: rows.map((row, at) => (at === index + 1 ? labels : row)),
        headerIndex: index + 1,
      };
    }
    // The table's own header is found: what follows is data.
    if (findsTable(mapped(parent))) break;
  }
  return { rows, headerIndex: null };
}
