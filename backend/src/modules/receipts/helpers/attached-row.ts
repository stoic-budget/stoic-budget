import type { EntityManager } from 'typeorm';
import type { Receipt } from '../../../entities/receipt.entity';
import { Statement } from '../../../entities/statement.entity';
import type { Transaction } from '../../../entities/transaction.entity';

/**
 * Whether the receipt booked this row itself rather than being attached to an
 * existing one. `createdTransaction` says so for receipts approved since the
 * app kept it: true is the row approval created; false is a row that existed
 * (a bank row, a payable's cash payment, a goal purchase), except the row on
 * the receipt's own scan statement, which confirming the scan also marks false.
 * For older receipts (null) a row with no statement, wallet or crypto wallet
 * counts as the receipt's own.
 */
export async function isBookedByReceipt(
  manager: EntityManager,
  receipt: Receipt,
  target: Transaction,
  workspaceId: string,
): Promise<boolean> {
  // An account picked for it later (a wallet) does not make it someone else's row.
  if (receipt.createdTransaction && target.id === receipt.transactionId) {
    return true;
  }
  if (target.statementId) {
    if (target.statementId !== receipt.statementId) {
      return false;
    }
    const statement = await manager.getRepository(Statement).findOne({
      where: { id: target.statementId, workspaceId },
      select: { id: true, parsingDetails: true },
    });
    return statement?.parsingDetails?.detectedBy === 'receipt-scan';
  }
  if (receipt.createdTransaction === false && target.id === receipt.transactionId) {
    return false;
  }
  return !(target.walletId || target.cryptoWalletId);
}
