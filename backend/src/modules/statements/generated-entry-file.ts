import type { Statement } from '../../entities/statement.entity';

/**
 * A row typed in by hand without a file gets a generated one-line CSV
 * (`manual-expense-<ms>.csv`) as its "document". That file and its "Parsing
 * details" page say nothing the row itself does not, so nothing offers to
 * open or preview it. A hand-typed row with a real uploaded file keeps it.
 */
export function isGeneratedEntryFile(
  statement: Pick<Statement, 'fileName' | 'parsingDetails'> | null | undefined,
): boolean {
  return (
    statement?.parsingDetails?.detectedBy === 'manual-expense' &&
    /^manual-expense-\d+\.csv$/.test(statement.fileName ?? '')
  );
}
