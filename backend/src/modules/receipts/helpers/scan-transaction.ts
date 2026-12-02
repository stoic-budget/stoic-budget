import type { EntityManager } from 'typeorm';
import type { Receipt } from '../../../entities/receipt.entity';
import { Statement } from '../../../entities/statement.entity';
import { Transaction } from '../../../entities/transaction.entity';

/**
 * The transaction a scan upload booked for this receipt. Only a scan's own
 * statement qualifies: a bank statement uploaded through the scan holds
 * unrelated rows.
 */
export async function findScanTransaction(
  manager: EntityManager,
  receipt: Receipt,
  workspaceId: string,
): Promise<Transaction | null> {
  if (!receipt.statementId) {
    return null;
  }
  const statement = await manager.getRepository(Statement).findOne({
    where: { id: receipt.statementId, workspaceId },
    select: {
      id: true,
      parsingDetails: true,
    },
  });
  if (statement?.parsingDetails?.detectedBy !== 'receipt-scan') {
    return null;
  }
  return manager
    .getRepository(Transaction)
    .findOne({ where: { statementId: statement.id, workspaceId } });
}
