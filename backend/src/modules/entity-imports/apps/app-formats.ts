import type { AppFileKind, AppName } from './app-model';

/**
 * The header rows of the exports this importer reads, each confirmed against
 * the app's documentation or source code (see the parsers). A file is
 * recognised only when every listed column is present; extra columns are fine.
 */
export type AppFormat =
  | 'ynab-register'
  | 'ynab-plan'
  | 'actual'
  | 'actual-basic'
  | 'firefly'
  | 'monarch';

const SIGNATURES: Array<{ format: AppFormat; app: AppName; kind: AppFileKind; columns: string[] }> =
  [
    {
      format: 'ynab-register',
      app: 'ynab',
      kind: 'register',
      columns: [
        'account',
        'date',
        'payee',
        'category group',
        'category',
        'memo',
        'outflow',
        'inflow',
      ],
    },
    {
      format: 'ynab-plan',
      app: 'ynab',
      kind: 'plan',
      columns: ['month', 'category group', 'category', 'assigned', 'activity', 'available'],
    },
    {
      format: 'actual',
      app: 'actual',
      kind: 'register',
      columns: ['account', 'date', 'payee', 'notes', 'category_group', 'category', 'amount'],
    },
    {
      format: 'actual-basic',
      app: 'actual',
      kind: 'register',
      columns: ['account', 'date', 'payee', 'notes', 'category', 'amount', 'reconciled'],
    },
    {
      format: 'monarch',
      app: 'monarch',
      kind: 'register',
      columns: ['date', 'merchant', 'category', 'account', 'original statement', 'notes', 'amount'],
    },
    {
      format: 'firefly',
      app: 'firefly',
      kind: 'register',
      columns: [
        'group_id',
        'journal_id',
        'type',
        'currency_code',
        'amount',
        'description',
        'date',
        'source_name',
        'source_type',
        'destination_name',
        'destination_type',
        'category',
      ],
    },
  ];

export interface DetectedFormat {
  format: AppFormat;
  app: AppName;
  kind: AppFileKind;
  /** Column index by lower-cased header name. */
  columns: Map<string, number>;
}

/**
 * Names an older export gave a column that a newer one calls something else
 * (YNAB renamed "Budgeted" to "Assigned"); read as the current name, the
 * amount is the same.
 */
const COLUMN_ALIASES: Record<string, string> = { budgeted: 'assigned' };

function headerColumns(headers: string[]): Map<string, number> {
  const columns = new Map<string, number>();
  headers.forEach((header, index) => {
    const key = header.trim().toLowerCase();
    if (key && !columns.has(key)) {
      columns.set(key, index);
    }
  });
  for (const [old, current] of Object.entries(COLUMN_ALIASES)) {
    const index = columns.get(old);
    if (index !== undefined && !columns.has(current)) {
      columns.set(current, index);
    }
  }
  return columns;
}

/** The export a file looks like when it is not quite one: which, and the columns it lacks. */
export interface NearestFormat {
  app: AppName;
  kind: AppFileKind;
  /** Column names as the export spells them. */
  missing: string[];
}

/**
 * The listed format a header row comes closest to, when it holds all but a
 * few of its columns (at most one missing, and at least three quarters present);
 * null for a file that resembles none of them.
 */
export function nearestAppFormat(headers: string[]): NearestFormat | null {
  const columns = headerColumns(headers);
  let best: NearestFormat | null = null;
  let bestMissing = Number.POSITIVE_INFINITY;
  for (const signature of SIGNATURES) {
    const missing = signature.columns.filter(name => !columns.has(name));
    const present = signature.columns.length - missing.length;
    if (
      missing.length <= 1 &&
      present * 4 >= signature.columns.length * 3 &&
      missing.length < bestMissing
    ) {
      best = { app: signature.app, kind: signature.kind, missing };
      bestMissing = missing.length;
    }
  }
  return best;
}

/** The export a header row belongs to, or null when it matches none of them. */
export function detectAppFormat(headers: string[]): DetectedFormat | null {
  const columns = headerColumns(headers);
  const match = SIGNATURES.find(signature => signature.columns.every(name => columns.has(name)));
  return match ? { format: match.format, app: match.app, kind: match.kind, columns } : null;
}

/** A cell by column name; '' when the column or the cell is missing. */
export const cellOf = (row: string[], columns: Map<string, number>, name: string): string => {
  const index = columns.get(name);
  return index === undefined ? '' : String(row[index] ?? '').trim();
};
