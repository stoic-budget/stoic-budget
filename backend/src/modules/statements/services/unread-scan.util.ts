import type { EntityManager } from 'typeorm';
import { Receipt } from '../../../entities/receipt.entity';
import type { Statement } from '../../../entities/statement.entity';
import { NOT_READ_NOTE } from '../../parsing/helpers/scan-reading-notes.helper';

/** A receipt whose photo could not be read and that nobody has filled in or attached since. */
export function isUnread(receipt: Receipt): boolean {
  const { amount, validationIssues } = receipt.parsedData ?? {};
  return Boolean(validationIssues?.includes(NOT_READ_NOTE)) && !amount && !receipt.transactionId;
}

/** The unread receipt a filed document stands for: uploading its file again reads it again. */
export async function unreadReceiptOf(
  manager: EntityManager,
  { id, workspaceId }: Statement,
): Promise<Receipt | null> {
  const receipt = await manager
    .getRepository(Receipt)
    .findOne({ where: { statementId: id, workspaceId: workspaceId as string } });
  return receipt && isUnread(receipt) ? receipt : null;
}
