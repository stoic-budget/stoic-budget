/**
 * The table version of Teach: a CSV or Excel statement the parser could not
 * read is imported by saying which column is which.
 */

/** What the Excel reader throws for a sheet with nothing to map. */
const EMPTY_SHEET = 'Excel file is empty or has no data rows';

/** Readings that come from the columns: a changed mapping can put them right. */
const COLUMN_REASONS = new Set([
  'nothing_extracted',
  'no_rows_kept',
  'rows_dropped',
  'amount_sides',
]);

export function canChooseColumns(statement: {
  status: string;
  fileType: string;
  source?: string;
  errorMessage?: string | null;
  totalTransactions?: number | null;
  parsingDetails?: {
    totalLinesProcessed?: number | null;
    validation?: { reasonCodes?: readonly string[] | null } | null;
  } | null;
}): boolean {
  if (!['csv', 'xlsx'].includes(statement.fileType) || statement.source === 'scan') {
    return false;
  }
  // Nothing but a header: there are no columns to sort out.
  if (statement.parsingDetails?.totalLinesProcessed === 0 && !statement.totalTransactions) {
    return false;
  }
  if (statement.status === 'error') {
    return statement.errorMessage !== EMPTY_SHEET;
  }
  const reasons = statement.parsingDetails?.validation?.reasonCodes ?? [];
  return statement.status === 'needs_review' && reasons.some(code => COLUMN_REASONS.has(code));
}
