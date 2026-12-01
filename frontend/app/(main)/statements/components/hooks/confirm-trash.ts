import { copiesElsewhere } from '@/app/lib/statement-copies-api';
import { isScanReceiptStatement, type StatementLike } from '../StatementsListView.utils';

type Text = { value: string };

/**
 * Asks before statements go to the trash, and says so when rows in other
 * documents copy their rows: those count instead while these are in the trash.
 */
export async function confirmTrash(
  statements: Pick<StatementLike, 'id' | 'source'>[],
  text: { confirmDelete: Text; confirmDeleteCopies: Text },
): Promise<boolean> {
  const ids = statements.filter(statement => !isScanReceiptStatement(statement)).map(s => s.id);
  const copies = ids.length > 0 ? await copiesElsewhere(ids) : 0;
  const question = text.confirmDelete.value.replace('{count}', String(statements.length));
  const note = copies > 0 ? text.confirmDeleteCopies.value.replace('{count}', String(copies)) : '';
  return window.confirm(note ? `${question}\n\n${note}` : question);
}
