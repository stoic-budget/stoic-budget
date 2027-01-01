import type { EntityManager } from 'typeorm';
import { Receipt } from '../../../entities/receipt.entity';
import type { Statement } from '../../../entities/statement.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { NOT_READ_NOTE } from '../../parsing/helpers/scan-reading-notes.helper';

// What a person may have filled in by hand; a photo that was not read has none of it. Not the
// currency: an unread receipt gets the workspace's.
const BY_HAND = ['amount', 'vendor', 'date', 'tax', 'categoryId'] as const;

/** A receipt whose photo could not be read, with nothing filled in and no row attached. */
export function isUnread({ parsedData, transactionId }: Receipt): boolean {
  return (
    Boolean(parsedData?.validationIssues?.includes(NOT_READ_NOTE)) &&
    !transactionId &&
    BY_HAND.every(field => !parsedData?.[field])
  );
}

/** Whether nobody has worked on the receipt or its document, so a new reading may replace both. */
export async function isUntouched(manager: EntityManager, receipt: Receipt): Promise<boolean> {
  const { statementId, workspaceId } = receipt;
  if (!(isUnread(receipt) && statementId)) {
    return false;
  }
  return !(await manager.getRepository(Transaction).existsBy({ statementId, workspaceId }));
}

/** The unread receipt a filed document stands for: uploading its file again reads it again. */
export async function unreadReceiptOf(
  manager: EntityManager,
  { id, workspaceId }: Statement,
): Promise<Receipt | null> {
  const receipt = await manager
    .getRepository(Receipt)
    .findOne({ where: { statementId: id, workspaceId: workspaceId as string } });
  return receipt && (await isUntouched(manager, receipt)) ? receipt : null;
}
